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
import { verifyQstashSignature } from '@/lib/qstash';
import { isDemoMode, resolveDemoAwareEnv } from '@/lib/demo-config';
import { removePushSubscriptionsForUser } from '@/lib/push-service';
import { forEachWithConcurrency } from '@/lib/concurrency';
import { LessonDuration } from '@/types/user-system';

const TIMEZONE = process.env.APP_TIMEZONE ?? 'Europe/Berlin';
const USER_CONCURRENCY = 10;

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
    return NextResponse.json({ ok: true, skipped: 'outside-window' });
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

  if (users.length === 0) {
    return NextResponse.json({
      ok: true,
      mode: forceSummaryMode ? 'forced-summary' : 'delta',
      forced: force,
      sendUnchanged,
      includePayload,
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

  const fetchDates = new Map<number, Date>();
  for (const user of users) {
    const targetDates = getNotificationSchoolDays(
      now,
      clampNotificationLookaheadSchoolDays(user.notificationLookaheadSchoolDays),
      { includeToday: demoMode }
    );
    for (const date of targetDates) {
      fetchDates.set(toUntisDateNumber(date), date);
    }
  }

  let substitutionsByDate: Map<number, ReturnType<typeof processApiResponse>>;
  try {
    const dateEntries = [...fetchDates.entries()];
    const fetched = await Promise.all(
      dateEntries.map(async ([dateNumber, date]) => {
        const raw = await fetchUntisRows(date);
        return {
          dateNumber,
          substitutions: processApiResponse(raw.rows),
        };
      })
    );
    substitutionsByDate = new Map(fetched.map((item) => [item.dateNumber, item.substitutions]));
  } catch (error) {
    console.error('Push dispatch skipped because substitution data could not be loaded.', error);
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

  if (forceSummaryMode) {
    let notificationsSent = 0;
    let usersTouched = 0;
    let skippedNoEligibleDevice = 0;
    let summaryUsersAttempted = 0;
    let summaryUsersSent = 0;
    let summaryNoMatchUsers = 0;
    let summaryTotalMatches = 0;

    await forEachWithConcurrency(users, USER_CONCURRENCY, async (user) => {
      const entries = toTimetableMatchEntries(user.timetableEntries);
      const lookaheadDays = getNotificationSchoolDays(
        now,
        clampNotificationLookaheadSchoolDays(user.notificationLookaheadSchoolDays),
        { includeToday: demoMode }
      );
      const matchCountsByDate = lookaheadDays.map((dayDate) => {
        const dateNumber = toUntisDateNumber(dayDate);
        const substitutions = substitutionsByDate.get(dateNumber) ?? [];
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
        return;
      }

      summaryUsersAttempted += 1;

      const firstRelevantDayIndex = matchCountsByDate.findIndex((count) => count > 0);
      const selectedDay =
        firstRelevantDayIndex >= 0
          ? lookaheadDays[firstRelevantDayIndex]
          : (lookaheadDays[0] ?? now);
      const selectedDateNumber = toUntisDateNumber(selectedDay);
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
    });

    return NextResponse.json({
      ok: true,
      mode: 'forced-summary',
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

  const notificationStates = await prisma.notificationState.findMany({
    where: {
      userId: { in: users.map((user) => user.id) },
      targetDate: { in: [...fetchDates.keys()] },
    },
    select: { userId: true, targetDate: true, lastFingerprint: true },
  });
  const fingerprintByUserDate = new Map(
    notificationStates.map((state) => [`${state.userId}:${state.targetDate}`, state.lastFingerprint])
  );

  await forEachWithConcurrency(users, USER_CONCURRENCY, async (user) => {
    const entries = toTimetableMatchEntries(user.timetableEntries);

    const lookaheadDays = getNotificationSchoolDays(
      now,
      clampNotificationLookaheadSchoolDays(user.notificationLookaheadSchoolDays),
      { includeToday: demoMode }
    );
    let userWasTouched = false;

    for (const dayDate of lookaheadDays) {
      const dateNumber = toUntisDateNumber(dayDate);
      const substitutions = substitutionsByDate.get(dateNumber) ?? [];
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

  return NextResponse.json({
    ok: true,
    mode: 'delta',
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
