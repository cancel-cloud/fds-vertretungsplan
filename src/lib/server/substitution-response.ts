import { NextRequest, NextResponse } from 'next/server';
import { parseDateParam } from '@/lib/date-utils';
import { getSubstitutionDateRange } from '@/lib/substitution-date-range';
import {
  SubstitutionApiResponse,
  SubstitutionApiSuccessResponse,
} from '@/types';
import { captureServerEvent } from '@/lib/analytics/posthog-server';
import { ANALYTICS_EVENTS } from '@/lib/analytics/events';
import { sanitizeDeviceId } from '@/lib/analytics/device-id';
import {
  normalizeDateParam,
  resolveSchoolName,
} from '@/app/api/substitutions/route-utils';
import {
  DEMO_RANGE_END_NUMBER,
  DEMO_RANGE_START_NUMBER,
  isDemoDateAllowed,
  isDemoMode,
} from '@/lib/demo-config';
import {
  buildDemoDatasetMissingMessage,
  getDemoRowsForDate,
  getStoredDemoDataset,
} from '@/lib/demo-substitutions';
import { UntisUpstreamError } from '@/lib/untis-client';

import { readSchoolDay } from './school-days';
import { formatDateForApi } from '@/lib/utils';

const META_RESPONSE_MESSAGE =
  'No substitution data found. Only configuration returned.';
const RESPONSE_CACHE_TTL_MS = 30_000;
const RESPONSE_CACHE_STALE_IF_ERROR_TTL_MS = 30 * 60 * 1000;
const RESPONSE_CACHE_MAX_AGE_SECONDS = Math.floor(RESPONSE_CACHE_TTL_MS / 1000);
const RESPONSE_CACHE_SWR_SECONDS = 60;
// After a failed refresh, serve stale data this long before asking WebUntis again.
const UPSTREAM_FAILURE_COOLDOWN_MS = 30_000;
const RESPONSE_CACHE_MAX_ENTRIES = 200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_MAX_ENTRIES = 1000;

// Best-effort in-memory controls for serverless instances.
// State is not durable across cold starts.
const responseCache = new Map<
  string,
  { timestamp: number; data: SubstitutionApiResponse; retryAt?: number }
>();
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: NextRequest) {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || 'unknown';
  }

  const realIp = req.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }

  return 'unknown';
}

function getDistinctId(req: NextRequest): string {
  const incoming = sanitizeDeviceId(req.headers.get('x-device-id'));
  return incoming ?? 'api-anonymous';
}

function pruneRateLimitStore(now: number) {
  for (const [ip, entry] of rateLimitStore.entries()) {
    if (now > entry.resetAt) {
      rateLimitStore.delete(ip);
    }
  }

  if (rateLimitStore.size <= RATE_LIMIT_MAX_ENTRIES) {
    return;
  }

  const entries = [...rateLimitStore.entries()].sort(
    (a, b) => a[1].resetAt - b[1].resetAt
  );
  const overflow = rateLimitStore.size - RATE_LIMIT_MAX_ENTRIES;
  for (let index = 0; index < overflow; index += 1) {
    rateLimitStore.delete(entries[index][0]);
  }
}

function pruneResponseCache(now: number) {
  for (const [key, entry] of responseCache.entries()) {
    if (now - entry.timestamp > RESPONSE_CACHE_STALE_IF_ERROR_TTL_MS) {
      responseCache.delete(key);
    }
  }

  if (responseCache.size <= RESPONSE_CACHE_MAX_ENTRIES) {
    return;
  }

  const entries = [...responseCache.entries()].sort(
    (a, b) => a[1].timestamp - b[1].timestamp
  );
  const overflow = responseCache.size - RESPONSE_CACHE_MAX_ENTRIES;

  for (let index = 0; index < overflow; index += 1) {
    responseCache.delete(entries[index][0]);
  }
}

function checkRateLimit(ip: string) {
  const now = Date.now();
  const entry = rateLimitStore.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitStore.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.resetAt - now) / 1000)
    );
    return { allowed: false, retryAfterSeconds };
  }

  entry.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

const cacheControlHeader = `public, max-age=${RESPONSE_CACHE_MAX_AGE_SECONDS}, s-maxage=${RESPONSE_CACHE_MAX_AGE_SECONDS}, stale-while-revalidate=${RESPONSE_CACHE_SWR_SECONDS}`;
// Aliases contain only date keys. Plans always live under their returned date.
const aliases = new Map<string, { date: number; timestamp: number }>();
async function lookup(school: string, anchor: number, offset = 0) {
  const key = `${school}:${anchor}:${offset}`;
  const alias = aliases.get(key);
  const cached = alias && responseCache.get(`${school}:${alias.date}`);
  const now = Date.now();
  if (
    alias &&
    cached &&
    cached.data.type === 'substitution' &&
    now - alias.timestamp < RESPONSE_CACHE_TTL_MS
  )
    return { data: cached.data, stale: false };
  try {
    if (cached?.retryAt && now < cached.retryAt)
      throw new UntisUpstreamError('Cooling down', { retryable: true });
    const day = await readSchoolDay(anchor, offset);
    if (!day) return null;
    if (day.status === 'import')
      throw new UntisUpstreamError('Import in progress', {
        retryable: true,
        code: 'IMPORT',
      });
    const data: SubstitutionApiSuccessResponse = {
      type: 'substitution',
      date: day.date,
      rows: day.rows,
      lastUpdate: day.lastUpdate,
    };
    const timestamp = Date.now();
    responseCache.set(`${school}:${day.date}`, { timestamp, data });
    aliases.set(key, { date: day.date, timestamp });
    if (aliases.size > RESPONSE_CACHE_MAX_ENTRIES)
      aliases.delete(aliases.keys().next().value!);
    return { data, stale: false };
  } catch (error) {
    if (error instanceof UntisUpstreamError && error.code === 'IMPORT')
      throw error;
    if (
      !alias ||
      !cached ||
      cached.data.type !== 'substitution' ||
      Date.now() - alias.timestamp > RESPONSE_CACHE_STALE_IF_ERROR_TTL_MS
    )
      throw error;
    if (!cached.retryAt || cached.retryAt <= Date.now())
      cached.retryAt = Date.now() + UPSTREAM_FAILURE_COOLDOWN_MS;
    return { data: cached.data, stale: true };
  }
}

// Slow offsets may still populate the shared cache, but must never consume
// the dashboard's remaining eight-second initial-render budget.
async function neighbour(
  school: string,
  anchor: number,
  offset: number,
  startedAt: number
) {
  const budget = Math.min(1500, 7500 - (Date.now() - startedAt));
  if (budget <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup(school, anchor, offset),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), budget);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getSubstitutionResponse(
  req: NextRequest,
  dashboard = false
) {
  const startedAt = Date.now();
  const distinctId = getDistinctId(req);
  const clientIp = getClientIp(req);

  pruneRateLimitStore(startedAt);
  pruneResponseCache(startedAt);

  const rateLimit = checkRateLimit(clientIp);
  if (!rateLimit.allowed) {
    void captureServerEvent(
      ANALYTICS_EVENTS.API_SUBSTITUTIONS_RATE_LIMITED,
      distinctId,
      {
        retry_after_seconds: rateLimit.retryAfterSeconds,
        ip_hash_source: clientIp !== 'unknown',
      }
    );

    return NextResponse.json(
      { error: 'Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': rateLimit.retryAfterSeconds.toString(),
        },
      }
    );
  }

  try {
    const { numeric } = normalizeDateParam(
      req.nextUrl.searchParams.get('date'),
      req.nextUrl.searchParams.get('dateOffset')
    );

    if (isDemoMode()) {
      if (!isDemoDateAllowed(numeric)) {
        return NextResponse.json(
          {
            error: `Demo-Modus erlaubt nur Daten zwischen ${DEMO_RANGE_START_NUMBER} und ${DEMO_RANGE_END_NUMBER}.`,
          },
          {
            status: 400,
            headers: {
              'Cache-Control': 'no-store',
            },
          }
        );
      }

      const cacheKey = `demo:${numeric}`;
      const cached = responseCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < RESPONSE_CACHE_TTL_MS) {
        return NextResponse.json(cached.data, {
          headers: {
            'Cache-Control': cacheControlHeader,
          },
        });
      }

      const dataset = await getStoredDemoDataset();
      if (!dataset) {
        const metaPayload: SubstitutionApiResponse = {
          type: 'meta',
          date: numeric,
          schoolName: 'demo-mode',
          message: buildDemoDatasetMissingMessage(),
        };

        responseCache.set(cacheKey, {
          timestamp: Date.now(),
          data: metaPayload,
        });
        pruneResponseCache(Date.now());

        return NextResponse.json(metaPayload, {
          headers: {
            'Cache-Control': cacheControlHeader,
          },
        });
      }

      const responsePayload: SubstitutionApiResponse = {
        type: 'substitution',
        date: numeric,
        rows: getDemoRowsForDate(dataset, numeric),
        lastUpdate: dataset.generatedAt,
      };

      responseCache.set(cacheKey, {
        timestamp: Date.now(),
        data: responsePayload,
      });
      pruneResponseCache(Date.now());

      return NextResponse.json(responsePayload, {
        headers: {
          'Cache-Control': cacheControlHeader,
        },
      });
    }

    const invalid = () =>
      NextResponse.json(
        { error: 'Datum außerhalb der verfügbaren Schultage.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    if (
      !parseDateParam(String(numeric)) ||
      (req.nextUrl.searchParams.has('date') &&
        !parseDateParam(req.nextUrl.searchParams.get('date')))
    )
      return invalid();
    const today = Number(
      formatDateForApi(getSubstitutionDateRange(new Date(startedAt)).today)
    );
    const school = resolveSchoolName();
    const base = await lookup(school, today);
    if (!base)
      return NextResponse.json(
        {
          type: 'meta',
          date: today,
          schoolName: school,
          message: META_RESPONSE_MESSAGE,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    let selected = base;
    let schoolDays: number[] | undefined;
    let calendarIncomplete = false;
    let stale = base.stale;
    if (
      dashboard ||
      numeric !== today ||
      req.nextUrl.searchParams.get('window') === '1'
    ) {
      const anchor = base.data.date;
      const [older, previous, next, last] = await Promise.all(
        [-2, -1, 1, 2].map((offset) =>
          neighbour(school, anchor, offset, startedAt)
        )
      );
      // Keep independent successes. Inconsistent pairs cannot prove either offset.
      const pastConflict =
        older && previous && older.data.date >= previous.data.date;
      const futureConflict = next && last && next.data.date >= last.data.date;
      const days = [
        ...(pastConflict ? [] : [older, previous]),
        base,
        ...(futureConflict ? [] : [next, last]),
      ].filter((day) => day !== null);
      schoolDays = days.map((day) => day.data.date);
      calendarIncomplete = days.length !== 5;
      if (calendarIncomplete) {
        // Only today's lookup proves the gap up to the base. Missing offsets
        // are unknown, never evidence of another holiday.
        const exact = days.find((day) => day.data.date === numeric);
        if (!exact && (numeric < today || numeric > anchor)) {
          return NextResponse.json(
            {
              date: numeric,
              schoolDays,
              calendarIncomplete,
              error: 'Der Plan für diesen Tag ist momentan nicht verfügbar.',
            },
            { status: 503, headers: { 'Cache-Control': 'no-store' } }
          );
        }
        selected = exact ?? base;
      } else {
        const end = days[days.length - 1];
        if (
          !dashboard &&
          ((numeric < schoolDays[0] && numeric < today) ||
            numeric > end.data.date)
        )
          return invalid();
        selected = days.find((day) => day.data.date >= numeric) ?? end;
      }
      stale = days.some((day) => day.stale);
    }
    const data = selected.data;
    void captureServerEvent(
      ANALYTICS_EVENTS.API_SUBSTITUTIONS_SUCCESS,
      distinctId,
      {
        date: data.date,
        row_count: data.rows.length,
        duration_ms: Date.now() - startedAt,
      }
    );
    return NextResponse.json(
      {
        ...data,
        schoolDays,
        ...(calendarIncomplete ? { calendarIncomplete } : {}),
      },
      {
        headers: {
          'Cache-Control': 'no-store',
          ...(stale ? { 'X-Data-Source': 'stale-cache' } : {}),
        },
      }
    );
  } catch (error) {
    console.error(
      'Failed to fetch WebUntis substitution data',
      error instanceof UntisUpstreamError ? error.code : 'unknown'
    );

    void captureServerEvent(
      ANALYTICS_EVENTS.API_SUBSTITUTIONS_ERROR,
      distinctId,
      {
        duration_ms: Date.now() - startedAt,
        message_length: error instanceof Error ? error.message.length : 0,
      }
    );

    const isUpstreamUnavailable =
      error instanceof UntisUpstreamError &&
      (error.retryable || error.status === 503 || error.status === 504);

    return NextResponse.json(
      {
        error: isUpstreamUnavailable
          ? 'Vertretungsdaten sind aktuell nicht erreichbar. Bitte versuche es in ein paar Minuten erneut.'
          : 'Fehler beim Laden der Vertretungen. Bitte versuchen Sie es später erneut.',
      },
      {
        status: isUpstreamUnavailable ? 503 : 500,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
