import { NextRequest } from 'next/server';
import type { User } from '@/generated/prisma/client';
import type { SubstitutionApiResponse } from '@/types';
import type { DashboardSnapshot } from '@/types/dashboard';
import type { DashboardScope } from '@/lib/dashboard-scope';
import type { TimetableMatchEntry } from '@/lib/schedule-matching';
import { getSubstitutionResponse } from '@/lib/server/substitution-response';
import { prisma } from '@/lib/prisma';
import { getLastPushTarget } from '@/lib/push-service';
import { parseDateParam, normalizeToSchoolDay } from '@/lib/date-utils';
import {
  clampSubstitutionDate,
  getSubstitutionDateRange,
} from '@/lib/substitution-date-range';
import { clampToDemoDate, DEMO_ANCHOR_DATE } from '@/lib/demo-config';
import { formatDateForApi } from '@/lib/utils';

type DashboardUser = Pick<
  User,
  | 'id'
  | 'email'
  | 'role'
  | 'onboardingCompletedAt'
  | 'onboardingSkippedAt'
  | 'notificationsEnabled'
  | 'notificationLookaheadSchoolDays'
>;
export type DashboardParams = Record<string, string | string[] | undefined>;
export const firstParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export async function loadDashboardSnapshot({
  user,
  scope,
  params,
  headers,
  demoMode,
}: {
  user: DashboardUser | null;
  scope: DashboardScope;
  params: DashboardParams;
  headers: Headers;
  demoMode: boolean;
}): Promise<DashboardSnapshot> {
  const range = getSubstitutionDateRange();
  let date = parseDateParam(firstParam(params.date) ?? null);
  if (
    !demoMode &&
    user &&
    scope === 'personal' &&
    firstParam(params.fromPush) === '1' &&
    !date
  ) {
    try {
      const target = await getLastPushTarget(user.id);
      date = target.targetDate
        ? parseDateParam(String(target.targetDate))
        : null;
    } catch {
      // Same fallback as the client: retain today's view if push lookup fails.
    }
  }
  const selectedDate = demoMode
    ? clampToDemoDate(normalizeToSchoolDay(date ?? DEMO_ANCHOR_DATE, 1))
    : clampSubstitutionDate(date ?? range.today, range);
  const dateKey = formatDateForApi(selectedDate);
  const snapshot: DashboardSnapshot = {
    dateKey,
    todayKey: formatDateForApi(range.today),
    substitutions: {
      dateKey,
      data: null,
      error: null,
      status: 200,
      isStale: false,
      fetchedAt: new Date().toISOString(),
    },
    entries: [],
    user: null,
    timetableError: null,
  };

  // Only public request identity is forwarded, never cookies or an untrusted host.
  const requestHeaders = new Headers();
  for (const name of ['x-forwarded-for', 'x-real-ip', 'x-device-id']) {
    const value = headers.get(name);
    if (value) requestHeaders.set(name, value);
  }
  const loadSubstitutions = async () => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // A slow upstream must not keep the first document pending indefinitely.
      // The response service may still finish and populate its public source cache.
      const response = await Promise.race([
        getSubstitutionResponse(
          new NextRequest(
            `https://fds.devbrew.dev/api/substitutions?date=${!demoMode && date ? formatDateForApi(date) : dateKey}`,
            { headers: requestHeaders }
          ),
          true
        ),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Initial data timeout')),
            8_000
          );
        }),
      ]);
      snapshot.substitutions.status = response.status;
      snapshot.substitutions.retryAfter =
        response.headers.get('Retry-After') ?? undefined;
      snapshot.substitutions.isStale =
        response.headers.get('X-Data-Source') === 'stale-cache';
      const payload = await response.json();
      if (!demoMode && payload.calendarIncomplete && payload.schoolDays?.length) {
        snapshot.calendarIncomplete = true;
        snapshot.schoolDays = payload.schoolDays;
        if (!response.ok && date) {
          snapshot.dateKey = snapshot.substitutions.dateKey = formatDateForApi(date);
        }
      }
      if (response.ok) {
        if (!demoMode && payload.schoolDays?.includes(payload.date)) {
          snapshot.schoolDays = payload.schoolDays;
          snapshot.dateKey = snapshot.substitutions.dateKey = String(
            payload.date
          );
        }
        // Never attribute a different day's upstream response to the selected date.
        if (String(payload.date) !== snapshot.dateKey) {
          snapshot.substitutions.status = 503;
          snapshot.substitutions.error =
            'Die gelieferten Vertretungsdaten gehören zu einem anderen Datum.';
          return;
        }
        snapshot.substitutions.data = payload as SubstitutionApiResponse;
      } else {
        snapshot.substitutions.error =
          typeof payload.error === 'string'
            ? payload.error
            : 'Vertretungsdaten konnten nicht geladen werden.';
      }
    } catch {
      snapshot.substitutions.status = 503;
      snapshot.substitutions.error =
        'Vertretungsdaten sind aktuell nicht erreichbar. Bitte versuche es später erneut.';
    } finally {
      clearTimeout(timeout);
    }
    snapshot.substitutions.fetchedAt = new Date().toISOString();
  };
  const loadTimetable = async () => {
    if (!user || scope !== 'personal') return;
    snapshot.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      onboardingCompletedAt: user.onboardingCompletedAt?.toISOString() ?? null,
      onboardingSkippedAt: user.onboardingSkippedAt?.toISOString() ?? null,
      notificationsEnabled: user.notificationsEnabled,
      notificationLookaheadSchoolDays: user.notificationLookaheadSchoolDays,
    };
    try {
      snapshot.entries = (await prisma.timetableEntry.findMany({
        where: { userId: user.id },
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
        orderBy: [{ weekday: 'asc' }, { startPeriod: 'asc' }],
      })) as TimetableMatchEntry[];
    } catch {
      snapshot.timetableError =
        'Persönliche Daten konnten nicht geladen werden.';
    }
  };
  await Promise.all([loadSubstitutions(), loadTimetable()]);
  return snapshot;
}
