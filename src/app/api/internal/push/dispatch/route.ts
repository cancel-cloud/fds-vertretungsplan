import { NextRequest, NextResponse } from 'next/server';
import { processApiResponse } from '@/lib/data-processing';
import { findRelevantSubstitutions, TimetableMatchEntry } from '@/lib/schedule-matching';
import { getPushAppName, isPushWindow, sendPushMessage } from '@/lib/push';
import { prisma } from '@/lib/prisma';
import {
  buildNotificationFingerprint,
  canonicalizeMatchKeys,
  clampNotificationLookaheadSchoolDays,
  getNotificationSchoolDays,
  resolveNotificationDeltaAction,
} from '@/lib/notification-state';
import { fetchUntisRows, toUntisDateNumber } from '@/lib/substitution-fetcher';
import { addSchoolDays, startOfLocalDay } from '@/lib/date-utils';
import { UntisUpstreamError } from '@/lib/untis-client';
import { verifyQstashSignature } from '@/lib/qstash';
import { isDemoMode, resolveDemoAwareEnv } from '@/lib/demo-config';
import { removePushSubscriptionsForUser } from '@/lib/push-service';
import { forEachWithConcurrency } from '@/lib/concurrency';
import { LessonDuration } from '@/types/user-system';

const TIMEZONE = process.env.APP_TIMEZONE ?? 'Europe/Berlin';
// Leave headroom for other requests in the default ten-connection pool.
const USER_CONCURRENCY = 8;

const getZonedDate = (source: Date): Date => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(source);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0');

  return new Date(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
};

const formatDateForQuery = (dateNumber: number): string => String(dateNumber);
const isIosEndpoint = (endpoint: string): boolean => endpoint.includes('web.push.apple.com');
type DeviceFilter = 'all' | 'ios' | 'desktop';

const parseDeviceFilter = (value: string | null): DeviceFilter => {
  if (value === 'ios' || value === 'desktop') {
    return value;
  }
  return 'all';
};

const toTimetableMatchEntries = (entries: Array<{
  id: string;
  weekday: TimetableMatchEntry['weekday'];
  startPeriod: number;
  duration: number;
  subjectCode: string;
  teacherCode: string;
  room: string | null;
  weekMode: TimetableMatchEntry['weekMode'];
}>): TimetableMatchEntry[] =>
  entries.map((entry) => ({
    id: entry.id,
    weekday: entry.weekday,
    startPeriod: entry.startPeriod,
    duration: entry.duration as LessonDuration,
    subjectCode: entry.subjectCode,
    teacherCode: entry.teacherCode,
    room: entry.room,
    weekMode: entry.weekMode,
  }));

const filterEligibleSubscriptions = <T extends { endpoint: string }>(
  subscriptions: T[],
  deviceFilter: DeviceFilter
): T[] =>
  subscriptions.filter((subscription) => {
    if (deviceFilter === 'all') {
      return true;
    }

    const ios = isIosEndpoint(subscription.endpoint);
    return deviceFilter === 'ios' ? ios : !ios;
  });

export async function POST(req: NextRequest) {
  return runDispatch(req);
}

export async function GET(req: NextRequest) {
  void req;
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } });
}

function hasValidBearerToken(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const expectedToken =
    resolveDemoAwareEnv('PUSH_CRON_SECRET', 'DEMO_PUSH_CRON_SECRET') ?? resolveDemoAwareEnv('CRON_SECRET', 'DEMO_CRON_SECRET');
  return Boolean(expectedToken && token === expectedToken);
}

// Upstream errors can include response bodies. Log only the failure category.
function dispatchFailureReason(error: unknown) {
  if (!(error instanceof UntisUpstreamError)) return 'fetch or processing failure';
  if (error.status) return `HTTP ${error.status}`;
  if (error.code === 'INVALID_DAY') return 'invalid day payload';
  if (error.cause instanceof Error && error.cause.name === 'TimeoutError') return 'timeout';
  return error.retryable ? 'network failure' : 'invalid response';
}

type DispatchResult = {
  ok: true;
  mode?: string;
  skipped?: string;
  skippedDays?: { differentDate: number; importInProgress: number };
  users?: number;
  usersTouched?: number;
  notificationsSent?: number;
  skippedUnchanged?: number;
  skippedNoEligibleDevice?: number;
  [key: string]: unknown;
};

// QStash does not keep successful response bodies, so each finished run logs its result.
// Pick counts explicitly: the response also carries filters such as a user's email.
function finishDispatch(result: DispatchResult) {
  const { mode, skipped, skippedDays, users, usersTouched, notificationsSent = 0, skippedUnchanged, skippedNoEligibleDevice } = result;
  console.info(
    'Push dispatch finished:',
    JSON.stringify({ mode, skipped, notificationsSent, usersTouched, users, skippedUnchanged, skippedNoEligibleDevice, skippedDays })
  );
  return NextResponse.json(result);
}

async function runDispatch(req: NextRequest) {
  const appName = getPushAppName();
  const demoMode = isDemoMode();
  const includePayload = process.env.PUSH_INCLUDE_PAYLOAD === 'true';
  const force = req.nextUrl.searchParams.get('force') === '1';
  const sendUnchanged = req.nextUrl.searchParams.get('sendUnchanged') === '1';
  const forceSummaryMode = force && sendUnchanged;
  const userEmailFilter = req.nextUrl.searchParams.get('userEmail')?.trim().toLowerCase() ?? '';
  const userIdFilter = req.nextUrl.searchParams.get('userId')?.trim() ?? '';
  const deviceFilter = parseDeviceFilter(req.nextUrl.searchParams.get('device'));
  const hasQstashSignature = Boolean(req.headers.get('upstash-signature'));

  if (hasQstashSignature) {
    const qstashValid = await verifyQstashSignature(req);
    if (!qstashValid) {
      const isDev = process.env.NODE_ENV !== 'production';
      if (!isDev || !hasValidBearerToken(req)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      console.warn('QStash signature mismatch accepted in development via Bearer fallback.');
    }
  } else {
    if (!hasValidBearerToken(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const now = getZonedDate(new Date());
  if (!force && !isPushWindow(now)) {
    return finishDispatch({ ok: true, skipped: 'outside-window' });
  }

  const users = await prisma.user.findMany({
    where: {
      ...(userEmailFilter ? { email: userEmailFilter } : {}),
      ...(userIdFilter ? { id: userIdFilter } : {}),
      notificationsEnabled: true,
      timetableEntries: {
        some: {},
      },
      pushSubscriptions: {
        some: {},
      },
    },
    select: {
      id: true,
      notificationLookaheadSchoolDays: true,
      timetableEntries: {
        select: {
          id: true,
          weekday: true,
          startPeriod: true,
          duration: true,
          subjectCode: true,
          teacherCode: true,
          room: true,
          weekMode: true,
        },
      },
      pushSubscriptions: {
        select: { endpoint: true, p256dh: true, auth: true },
      },
    },
  });

  const skippedDays = { differentDate: 0, importInProgress: 0 };
  if (users.length === 0) {
    return finishDispatch({
      ok: true,
      mode: forceSummaryMode ? 'forced-summary' : 'delta',
      forced: force,
      sendUnchanged,
      includePayload,
      skippedDays,
      users: 0,
      usersTouched: 0,
      notificationsSent: 0,
      skippedUnchanged: 0,
      skippedNoEligibleDevice: 0,
      summaryUsersAttempted: 0,
      summaryUsersSent: 0,
      summaryNoMatchUsers: 0,
      summaryTotalMatches: 0,
    });
  }

  const today = startOfLocalDay(now);
  const todayNumber = toUntisDateNumber(today);
  let includeReturnDay = false;
  const targetDays = (count: number) => [
    ...(includeReturnDay ? [today] : []),
    ...getNotificationSchoolDays(now, clampNotificationLookaheadSchoolDays(count), { includeToday: demoMode }),
  ];
  const substitutionsByDate = new Map<number, ReturnType<typeof processApiResponse>>();
  try {
    // A later monitor date confirms a day off only for a valid, complete plan.
    // Probe the previous weekday (Friday on Monday) to detect the first day back.
    if (!demoMode) {
      const current = await fetchUntisRows(today);
      if (current.status === 'importInProgress' || current.date > todayNumber) {
        const importing = current.status === 'importInProgress';
        if (importing) skippedDays.importInProgress++;
        else skippedDays.differentDate++;
        return finishDispatch({ ok: true, skipped: importing ? 'import-in-progress' : 'no-school-today', skippedDays, notificationsSent: 0 });
      }
      const previous = await fetchUntisRows(addSchoolDays(today, -1));
      if (previous.status === 'importInProgress') {
        skippedDays.importInProgress++;
        return finishDispatch({ ok: true, skipped: 'import-in-progress', skippedDays, notificationsSent: 0 });
      }
      includeReturnDay = previous.date === todayNumber;
      if (includeReturnDay) substitutionsByDate.set(current.date, processApiResponse(current.rows));
    }
    const count = users.reduce((max, user) => Math.max(max, clampNotificationLookaheadSchoolDays(user.notificationLookaheadSchoolDays)), 1);
    const candidates = getNotificationSchoolDays(now, count, { includeToday: demoMode });
    // Finish every upstream read before touching state. A skipped weekday ends
    // the entire horizon, even if a later candidate is itself a school day.
    const days = await Promise.all(candidates.map(date => fetchUntisRows(date)));
    let beyondBreak = false;
    for (const [index, day] of days.entries()) {
      if (day.status === 'importInProgress') {
        skippedDays.importInProgress++;
      } else if (day.date !== toUntisDateNumber(candidates[index])) {
        skippedDays.differentDate++;
        beyondBreak = true;
      } else if (!beyondBreak) {
        substitutionsByDate.set(day.date, processApiResponse(day.rows));
      }
    }
  } catch (error) {
    console.error('Push dispatch failed:', dispatchFailureReason(error));
    return NextResponse.json(
      {
        ok: false,
        forced: force,
        includePayload,
        error: 'upstream-unavailable',
      },
      { status: 503 }
    );
  }

  const availableDays = (count: number) =>
    targetDays(count).flatMap((dayDate) => {
      const dateNumber = toUntisDateNumber(dayDate);
      const substitutions = substitutionsByDate.get(dateNumber);
      // An absent day must never be reconciled as an empty plan.
      return substitutions === undefined ? [] : [{ dayDate, dateNumber, substitutions }];
    });

  if (forceSummaryMode) {
    let notificationsSent = 0;
    let usersTouched = 0;
    let skippedNoEligibleDevice = 0;
    let summaryUsersAttempted = 0;
    let summaryUsersSent = 0;
    let summaryNoMatchUsers = 0;
    let summaryTotalMatches = 0;

    for (const user of users) {
      const entries = toTimetableMatchEntries(user.timetableEntries);
      const lookaheadDays = availableDays(user.notificationLookaheadSchoolDays);
      if (lookaheadDays.length === 0) continue;
      const matchCountsByDate = lookaheadDays.map(({ dayDate, substitutions }) => {
        const matches = findRelevantSubstitutions(substitutions, entries, dayDate);
        return matches.length;
      });

      const totalMatches = matchCountsByDate.reduce((sum, count) => sum + count, 0);
      summaryTotalMatches += totalMatches;
      if (totalMatches === 0) {
        summaryNoMatchUsers += 1;
      }

      const eligibleSubscriptions = filterEligibleSubscriptions(user.pushSubscriptions, deviceFilter);
      if (eligibleSubscriptions.length === 0) {
        skippedNoEligibleDevice += 1;
        continue;
      }

      summaryUsersAttempted += 1;

      const firstRelevantDayIndex = matchCountsByDate.findIndex((count) => count > 0);
      const selectedDateNumber = lookaheadDays[Math.max(0, firstRelevantDayIndex)].dateNumber;
      const lookaheadCount = lookaheadDays.length;
      const payload = includePayload
        ? {
            title: `${appName} · Übersicht`,
            body:
              totalMatches > 0
                ? `Du hast ${totalMatches} relevante Vertretung(en) im Zeitraum von ${lookaheadCount} Schultagen.`
                : `Keine relevanten Vertretungen im Zeitraum von ${lookaheadCount} Schultagen.`,
            url: `/stundenplan/dashboard?date=${formatDateForQuery(selectedDateNumber)}`,
          }
        : null;

      let sentForUser = 0;
      const staleEndpoints: string[] = [];

      for (const subscription of eligibleSubscriptions) {
        const result = await sendPushMessage(
          {
            endpoint: subscription.endpoint,
            p256dh: subscription.p256dh,
            auth: subscription.auth,
          },
          payload
        );

        if (result.ok) {
          sentForUser += 1;
          notificationsSent += 1;
        } else if (result.remove) {
          staleEndpoints.push(subscription.endpoint);
        }
      }

      if (staleEndpoints.length > 0) {
        await removePushSubscriptionsForUser(user.id, staleEndpoints);
      }

      if (sentForUser > 0) {
        usersTouched += 1;
        summaryUsersSent += 1;
      }
    }

    return finishDispatch({
      ok: true,
      mode: 'forced-summary',
      skippedDays,
      forced: force,
      sendUnchanged,
      filters: {
        userEmail: userEmailFilter || null,
        userId: userIdFilter || null,
        device: deviceFilter,
      },
      includePayload,
      users: users.length,
      usersTouched,
      notificationsSent,
      skippedUnchanged: 0,
      skippedNoEligibleDevice,
      summaryUsersAttempted,
      summaryUsersSent,
      summaryNoMatchUsers,
      summaryTotalMatches,
    });
  }

  let notificationsSent = 0;
  let usersTouched = 0;
  let skippedUnchanged = 0;
  let skippedNoEligibleDevice = 0;

  const eligibleUsers = users.filter(
    (user) => availableDays(user.notificationLookaheadSchoolDays).length > 0
  );
  const notificationStates = eligibleUsers.length === 0 ? [] : await prisma.notificationState.findMany({
    where: {
      userId: { in: eligibleUsers.map((user) => user.id) },
      targetDate: { in: [...substitutionsByDate.keys()] },
    },
    select: { userId: true, targetDate: true, lastFingerprint: true },
  });
  const fingerprintByUserDate = new Map(
    notificationStates.map((state) => [`${state.userId}:${state.targetDate}`, state.lastFingerprint])
  );

  await forEachWithConcurrency(eligibleUsers, USER_CONCURRENCY, async (user) => {
    const entries = toTimetableMatchEntries(user.timetableEntries);

    const lookaheadDays = availableDays(user.notificationLookaheadSchoolDays);
    let userWasTouched = false;

    for (const { dayDate, dateNumber, substitutions } of lookaheadDays) {
      const matches = findRelevantSubstitutions(substitutions, entries, dayDate);
      const keys = canonicalizeMatchKeys(matches);
      const currentMatchCount = keys.length;
      const currentFingerprint =
        currentMatchCount > 0 ? buildNotificationFingerprint(user.id, dateNumber, keys) : null;
      const previousFingerprint = fingerprintByUserDate.get(`${user.id}:${dateNumber}`) ?? null;

      const action = resolveNotificationDeltaAction(
        previousFingerprint,
        currentFingerprint,
        currentMatchCount
      );

      if (action === 'clear') {
        await prisma.notificationState.deleteMany({
          where: {
            userId: user.id,
            targetDate: dateNumber,
          },
        });
        continue;
      }

      if (action === 'skip') {
        if (!sendUnchanged || currentMatchCount <= 0) {
          skippedUnchanged += 1;
          continue;
        }
      }

      let sentForThisFingerprint = 0;
      const staleEndpoints: string[] = [];
      const eligibleSubscriptions = filterEligibleSubscriptions(user.pushSubscriptions, deviceFilter);

      if (eligibleSubscriptions.length === 0) {
        skippedNoEligibleDevice += 1;
        continue;
      }

      const titleDate = dayDate.toLocaleDateString('de-DE', {
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
      });

      for (const subscription of eligibleSubscriptions) {
        const payload = includePayload
          ? {
              title: `${appName} · ${titleDate}`,
              body: `${currentMatchCount} Änderung(en) betreffen deinen Stundenplan.`,
              url: `/stundenplan/dashboard?date=${formatDateForQuery(dateNumber)}`,
              tag: `fds-sub-${dateNumber}-${currentFingerprint?.slice(0, 8) ?? '00000000'}`,
            }
          : null;

        const result = await sendPushMessage(
          {
            endpoint: subscription.endpoint,
            p256dh: subscription.p256dh,
            auth: subscription.auth,
          },
          payload
        );

        if (result.ok) {
          sentForThisFingerprint += 1;
        } else if (result.remove) {
          staleEndpoints.push(subscription.endpoint);
        }
      }

      if (staleEndpoints.length > 0) {
        await removePushSubscriptionsForUser(user.id, staleEndpoints);
      }

      if (sentForThisFingerprint > 0) {
        notificationsSent += sentForThisFingerprint;
        if (!userWasTouched) {
          usersTouched += 1;
          userWasTouched = true;
        }

        await prisma.notificationState.upsert({
          where: {
            userId_targetDate: {
              userId: user.id,
              targetDate: dateNumber,
            },
          },
          update: {
            lastFingerprint: currentFingerprint!,
            lastMatchCount: currentMatchCount,
            lastSentAt: new Date(),
          },
          create: {
            userId: user.id,
            targetDate: dateNumber,
            lastFingerprint: currentFingerprint!,
            lastMatchCount: currentMatchCount,
            lastSentAt: new Date(),
          },
        });

        await prisma.notificationFingerprint.createMany({
          data: [
            {
              userId: user.id,
              targetDate: dateNumber,
              fingerprint: currentFingerprint!,
            },
          ],
          skipDuplicates: true,
        });
      }
    }
  });

  return finishDispatch({
    ok: true,
    mode: 'delta',
    skippedDays,
    forced: force,
    sendUnchanged,
    filters: {
      userEmail: userEmailFilter || null,
      userId: userIdFilter || null,
      device: deviceFilter,
    },
    includePayload,
    users: users.length,
    usersTouched,
    notificationsSent,
    skippedUnchanged,
    skippedNoEligibleDevice,
    summaryUsersAttempted: 0,
    summaryUsersSent: 0,
    summaryNoMatchUsers: 0,
    summaryTotalMatches: 0,
  });
}
