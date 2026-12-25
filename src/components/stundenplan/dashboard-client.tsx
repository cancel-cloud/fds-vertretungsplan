'use client';

import Link from 'next/link';
import type { DashboardSnapshot } from '@/types/dashboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Calendar, CalendarDays, Loader2 } from 'lucide-react';
import { clampSubstitutionDate, getSubstitutionDateRange, isSubstitutionDateAllowed } from '@/lib/substitution-date-range';
import { formatDateForApi } from '@/lib/utils';
import { addSchoolDays, formatChipDate, formatLongDate, isSameDay, normalizeToSchoolDay, parseDateParam, startOfLocalDay } from '@/lib/date-utils';
import { useSubstitutions } from '@/hooks/use-substitutions';
import { useSubstitutionPolling } from '@/hooks/use-substitution-polling';
import { findRelevantSubstitutions, TimetableMatchEntry } from '@/lib/schedule-matching';
import { filterSubstitutions } from '@/lib/data-processing';
import { SubstitutionCard } from '@/components/substitution-card';
import { CalendarWidget } from '@/components/calendar-widget';
import { SearchInput } from '@/components/search-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApplePushPromoCard } from '@/components/stundenplan/apple-push-promo-card';
import { GuestLoginPromoCard } from '@/components/stundenplan/guest-login-promo-card';
import { DashboardScope, DASHBOARD_SCOPE_PARAM, resolveDashboardScope } from '@/lib/dashboard-scope';
import { buildLoginHref, buildPathWithSearchParams } from '@/lib/login-target';
import { LessonDuration, WeekMode, Weekday } from '@/types/user-system';
import {
  DEMO_ANCHOR_DATE,
  DEMO_RANGE_END_DATE,
  DEMO_RANGE_START_DATE,
  clampToDemoDate,
  isDemoDateAllowed,
} from '@/lib/demo-config';

const FUTURE_LIMIT_NOTICE = 'Auf Wunsch der Lehrkräfte zeigt die Vorschau den ersten Schultag ab heute und die zwei folgenden Schultage.';

interface DashboardClientProps {
  initialScope: DashboardScope;
  isAuthenticated: boolean;
  isDemoMode?: boolean;
  initialSnapshot?: DashboardSnapshot;
}

interface UserData {
  id: string;
  email: string;
  role: 'USER' | 'ADMIN';
  onboardingCompletedAt: string | null;
  onboardingSkippedAt: string | null;
  notificationsEnabled: boolean;
  notificationLookaheadSchoolDays: number;
}

interface TimetableEntryResponse {
  id: string;
  weekday: Weekday;
  startPeriod: number;
  duration: LessonDuration;
  subjectCode: string;
  teacherCode: string;
  room: string | null;
  weekMode: WeekMode;
}

export function DashboardClient(props: DashboardClientProps) {
  // A server refresh must replace the date selection and its seeded rows together.
  const snapshot = props.initialSnapshot;
  const key = snapshot && `${snapshot.todayKey}-${snapshot.schoolDays?.join(',') ?? 'unknown'}`;
  return <DashboardView key={key} {...props} />;
}

function DashboardView({ initialScope, isAuthenticated, isDemoMode = false, initialSnapshot }: DashboardClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamsString = searchParams.toString();
  const queryDateParam = searchParams.get('date');
  const queryScopeParam = searchParams.get(DASHBOARD_SCOPE_PARAM);
  const querySearchParam = searchParams.get('search') ?? '';
  const fromPush = searchParams.get('fromPush') === '1';

  const queryDate = useMemo(() => parseDateParam(queryDateParam), [queryDateParam]);
  const resolvedQueryScope = useMemo(() => resolveDashboardScope(queryScopeParam, initialScope), [initialScope, queryScopeParam]);
  const effectiveQueryScope = isAuthenticated ? resolvedQueryScope : 'all';
  const demoAnchorDate = useMemo(() => new Date(DEMO_ANCHOR_DATE), []);
  const demoMinDate = useMemo(() => new Date(DEMO_RANGE_START_DATE), []);
  const demoMaxDate = useMemo(() => new Date(DEMO_RANGE_END_DATE), []);

  const [scope, setScope] = useState<DashboardScope>(isAuthenticated ? initialScope : 'all');
  const [searchQuery, setSearchQuery] = useState(querySearchParam);
  const [dateRange, setDateRange] = useState(() => getSubstitutionDateRange(initialSnapshot ? new Date(`${initialSnapshot.todayKey.slice(0, 4)}-${initialSnapshot.todayKey.slice(4, 6)}-${initialSnapshot.todayKey.slice(6, 8)}T12:00:00Z`) : undefined, initialSnapshot?.schoolDays, initialSnapshot?.calendarIncomplete));
  const [requestedDate, setSelectedDate] = useState<Date>(() =>
    initialSnapshot ? parseDateParam(initialSnapshot.dateKey)! : isDemoMode ? demoAnchorDate : clampSubstitutionDate(queryDate ?? dateRange.today, dateRange)
  );
  const selectedDate = useMemo(
    () => isDemoMode ? requestedDate : clampSubstitutionDate(requestedDate, dateRange),
    [dateRange, isDemoMode, requestedDate]
  );

  const refreshedDay = useRef<string | null>(null);
  useEffect(() => {
    if (isDemoMode) return;
    // Anchor elapsed time to the server, even when the device is days off.
    // Ask Next for a new snapshot once per server day, without a document reload.
    const mountedAt = Date.now();
    const serverTime = Date.parse(initialSnapshot?.substitutions.fetchedAt ?? '');
    const refresh = () => {
      if (initialSnapshot) {
        const estimated = new Date(serverTime + (Date.now() - mountedAt));
        if (refreshedDay.current !== initialSnapshot.todayKey && Number.isFinite(serverTime) && !isSameDay(dateRange.today, getSubstitutionDateRange(estimated).today)) {
          refreshedDay.current = initialSnapshot.todayKey;
          router.refresh();
        }
        return;
      }
      const next = getSubstitutionDateRange();
      setDateRange((previous) => isSameDay(previous.today, next.today) ? previous : next);
    };
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isDemoMode, initialSnapshot, dateRange.today, router]);
  const skipInitialTimetableLoad = useRef(Boolean(initialSnapshot && initialScope === 'personal' && !initialSnapshot.timetableError));
  const [entries, setEntries] = useState<TimetableMatchEntry[]>(initialSnapshot?.entries ?? []);
  const [user, setUser] = useState<UserData | null>(initialSnapshot?.user ?? null);
  const [loadingTimetable, setLoadingTimetable] = useState(!initialSnapshot && initialScope === 'personal' && isAuthenticated);
  const [timetableError, setTimetableError] = useState<string | null>(initialSnapshot?.timetableError ?? null);
  const [isCalendarDialogOpen, setIsCalendarDialogOpen] = useState(false);
  const [isInitialDateResolved, setIsInitialDateResolved] = useState(
    () => Boolean(initialSnapshot) || !(initialScope === 'personal' && isAuthenticated && fromPush && !queryDate)
  );
  const searchQueryRef = useRef(querySearchParam);
  const pendingSearchQueryRef = useRef<string | null>(null);

  const { substitutions, isLoading, error, metaResponse, resolvedDateKey, lastUpdate, isStale, fetchedAt, refetch } = useSubstitutions(selectedDate, initialSnapshot?.substitutions);

  const guestSafeSearchParamsString = useMemo(() => {
    const params = new URLSearchParams(searchParamsString);
    params.delete('fromPush');

    if (!isAuthenticated && queryScopeParam != null && queryScopeParam !== 'all') {
      params.set(DASHBOARD_SCOPE_PARAM, 'all');
    }

    return params.toString();
  }, [isAuthenticated, queryScopeParam, searchParamsString]);
  const guestLoginHref = useMemo(
    () => buildLoginHref(pathname, guestSafeSearchParamsString),
    [guestSafeSearchParamsString, pathname]
  );
  const isPersonalScope = scope === 'personal';

  // Only sync scope FROM URL (browser back/forward, external link).
  // Exclude local `scope` from deps to avoid reverting during programmatic changes.
  useEffect(() => {
    setScope(effectiveQueryScope);
  }, [effectiveQueryScope]);

  useEffect(() => {
    if (isAuthenticated || queryScopeParam == null || queryScopeParam === 'all') {
      return;
    }

    router.replace(buildPathWithSearchParams(pathname, guestSafeSearchParamsString), { scroll: false });
  }, [guestSafeSearchParamsString, isAuthenticated, pathname, queryScopeParam, router]);

  // Only sync search FROM URL (browser back/forward, shared link).
  useEffect(() => {
    const pendingSearchQuery = pendingSearchQueryRef.current;
    if (pendingSearchQuery !== null) {
      if (querySearchParam === pendingSearchQuery) {
        pendingSearchQueryRef.current = null;
      }
      return;
    }

    setSearchQuery(querySearchParam);
    searchQueryRef.current = querySearchParam;
  }, [querySearchParam]);

  const searchUrlTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(searchUrlTimeoutRef.current), []);

  useEffect(() => {
    const fallbackDate = isDemoMode ? demoAnchorDate : fromPush && initialSnapshot ? parseDateParam(initialSnapshot.dateKey)! : dateRange.today;
    const normalizedQueryDate = normalizeToSchoolDay(queryDate ?? fallbackDate, 1);
    const nextDate = isDemoMode ? clampToDemoDate(normalizedQueryDate) : clampSubstitutionDate(queryDate ?? fallbackDate, dateRange);
    setSelectedDate((previous) => {
      const normalizedPrevious = startOfLocalDay(previous);
      if (normalizedPrevious.getTime() === nextDate.getTime()) {
        return previous;
      }
      return nextDate;
    });
  }, [dateRange, demoAnchorDate, fromPush, initialSnapshot, isDemoMode, queryDate]);

  useEffect(() => {
    if (isDemoMode || !queryDateParam) return;
    const allowedDate = clampSubstitutionDate(queryDate ?? dateRange.today, dateRange);
    const desiredDate = formatDateForApi(allowedDate);
    if (queryDateParam === desiredDate) return;
    const params = new URLSearchParams(guestSafeSearchParamsString);
    params.delete('fromPush');
    params.set('date', desiredDate);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [dateRange, guestSafeSearchParamsString, isDemoMode, pathname, queryDate, queryDateParam, router]);

  useEffect(() => {
    if (!isDemoMode) {
      return;
    }

    const desiredDate = formatDateForApi(clampToDemoDate(normalizeToSchoolDay(queryDate ?? demoAnchorDate, 1)));
    if (queryDateParam === desiredDate) {
      return;
    }

    const params = new URLSearchParams(searchParamsString);
    params.delete('fromPush');
    params.set('date', desiredDate);
    params.set(DASHBOARD_SCOPE_PARAM, scope);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [demoAnchorDate, isDemoMode, pathname, queryDate, queryDateParam, router, scope, searchParamsString]);

  useEffect(() => {
    if (isDemoMode) {
      setIsInitialDateResolved(true);
      return;
    }

    if (!isPersonalScope || !isAuthenticated || !fromPush || queryDate) {
      setIsInitialDateResolved(true);
      return;
    }

    setIsInitialDateResolved(false);
    let active = true;

    const resolveTargetDate = async () => {
      try {
        const response = await fetch('/api/push/last-target');
        if (!response.ok) {
          if (active) {
            setIsInitialDateResolved(true);
          }
          return;
        }

        const data = (await response.json()) as { targetDate: number | null };
        if (!active) {
          return;
        }

        const params = new URLSearchParams(searchParamsString);
        params.delete('fromPush');
        params.set(DASHBOARD_SCOPE_PARAM, 'personal');

        if (typeof data.targetDate === 'number') {
          const target = parseDateParam(String(data.targetDate));
          if (target) {
            const normalized = clampSubstitutionDate(target, dateRange);
            setSelectedDate(normalized);
            params.set('date', formatDateForApi(normalized));
            setIsInitialDateResolved(true);
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
            return;
          }
        }

        setIsInitialDateResolved(true);
        router.replace(`${pathname}${params.toString() ? `?${params.toString()}` : ''}`, { scroll: false });
      } catch {
        // Keep current view if lookup fails.
        if (active) {
          setIsInitialDateResolved(true);
        }
      }
    };

    void resolveTargetDate();

    return () => {
      active = false;
    };
  }, [dateRange, fromPush, isAuthenticated, isDemoMode, isPersonalScope, pathname, queryDate, router, searchParamsString]);

  useEffect(() => {
    if (!isPersonalScope || !isAuthenticated) {
      setUser(null);
      setEntries([]);
      setTimetableError(null);
      setLoadingTimetable(false);
      return;
    }

    if (skipInitialTimetableLoad.current) {
      skipInitialTimetableLoad.current = false;
      return;
    }

    const load = async () => {
      try {
        setLoadingTimetable(true);
        setTimetableError(null);

        const [meResponse, timetableResponse] = await Promise.all([fetch('/api/me'), fetch('/api/timetable')]);
        if (meResponse.status === 401 || timetableResponse.status === 401) {
          router.replace(buildLoginHref(pathname, searchParamsString));
          return;
        }

        if (!meResponse.ok || !timetableResponse.ok) {
          throw new Error('Persönliche Daten konnten nicht geladen werden.');
        }

        const meData = (await meResponse.json()) as { user: UserData };
        const timetableData = (await timetableResponse.json()) as { entries: TimetableEntryResponse[] };

        setUser(meData.user);
        setEntries(
          timetableData.entries.map((entry) => ({
            id: entry.id,
            weekday: entry.weekday,
            startPeriod: entry.startPeriod,
            duration: entry.duration,
            subjectCode: entry.subjectCode,
            teacherCode: entry.teacherCode,
            room: entry.room,
            weekMode: entry.weekMode,
          }))
        );
      } catch (loadError) {
        setTimetableError(loadError instanceof Error ? loadError.message : 'Daten konnten nicht geladen werden.');
      } finally {
        setLoadingTimetable(false);
      }
    };

    void load();
  }, [isAuthenticated, isPersonalScope, pathname, router, searchParamsString]);

  const pollingEnabled =
    isPersonalScope &&
    process.env.NEXT_PUBLIC_ENABLE_FOREGROUND_POLLING_NOTIFICATIONS === 'true' &&
    Boolean(user?.notificationsEnabled) &&
    entries.length > 0 &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted';

  useSubstitutionPolling({
    userId: user?.id ?? null,
    entries,
    enabled: pollingEnabled,
    demoMode: isDemoMode,
    lookahead: user?.notificationLookaheadSchoolDays,
  });

  const relevantMatches = useMemo(
    () => (isPersonalScope ? findRelevantSubstitutions(substitutions, entries, selectedDate) : []),
    [entries, isPersonalScope, selectedDate, substitutions]
  );

  const visibleSubstitutions = useMemo(
    () => (isPersonalScope ? relevantMatches.map((match) => match.substitution) : substitutions),
    [isPersonalScope, relevantMatches, substitutions]
  );
  const filteredVisibleSubstitutions = useMemo(
    () => filterSubstitutions(visibleSubstitutions, { search: searchQuery, categories: [] }),
    [searchQuery, visibleSubstitutions]
  );
  const hasSearchActive = searchQuery.trim().length > 0;

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    searchQueryRef.current = value;
    pendingSearchQueryRef.current = value;

    // Debounce URL sync so typing stays responsive; filtering is already client-side.
    clearTimeout(searchUrlTimeoutRef.current);
    searchUrlTimeoutRef.current = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      params.delete('fromPush');

      if (!isAuthenticated && queryScopeParam != null && queryScopeParam !== 'all') {
        params.set(DASHBOARD_SCOPE_PARAM, 'all');
      }

      if (value.trim()) {
        params.set('search', value);
      } else {
        params.delete('search');
      }

      const nextPath = `${pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState(null, '', nextPath);
      if (pendingSearchQueryRef.current === value) {
        pendingSearchQueryRef.current = null;
      }
    }, 300);
  };

  const setDate = (date: Date, targetScope = scope) => {
    const normalizedInput = normalizeToSchoolDay(date, 1);
    const normalized = isDemoMode ? clampToDemoDate(normalizedInput) : clampSubstitutionDate(normalizedInput, dateRange);
    if (isDemoMode && !isDemoDateAllowed(normalized)) {
      return;
    }

    setSelectedDate(normalized);

    const params = new URLSearchParams(searchParams.toString());
    params.delete('fromPush');
    params.set('date', formatDateForApi(normalized));
    params.set(DASHBOARD_SCOPE_PARAM, targetScope);
    if (searchQueryRef.current.trim()) {
      params.set('search', searchQueryRef.current);
    } else {
      params.delete('search');
    }
    const nextPath = `${pathname}?${params.toString()}`;
    if (targetScope === scope) {
      // The client loads the new day itself; a router navigation would load it on the server as well.
      window.history.replaceState(null, '', nextPath);
      return;
    }
    // Scope changes go through the server, which checks access to the personal view.
    router.replace(nextPath, { scroll: false });
  };

  const setScopeAndSync = (nextScope: DashboardScope) => {
    if (nextScope === scope) {
      return;
    }

    if (nextScope === 'personal' && !isAuthenticated) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('fromPush');
      params.set('date', formatDateForApi(normalizeToSchoolDay(selectedDate, 1)));
      params.set(DASHBOARD_SCOPE_PARAM, 'personal');
      router.push(buildLoginHref(pathname, params));
      return;
    }

    setScope(nextScope);
    setDate(selectedDate, nextScope);
  };

  const schoolToday = useMemo(
    () => (isDemoMode ? demoAnchorDate : normalizeToSchoolDay(dateRange.today, 1)),
    [dateRange, demoAnchorDate, isDemoMode]
  );
  const schoolTomorrow = useMemo(() => addSchoolDays(schoolToday, 1), [schoolToday]);
  const schoolAfterTomorrow = useMemo(() => addSchoolDays(schoolToday, 2), [schoolToday]);
  const quickDateStrip = useMemo(
    () => dateRange.upcoming ?? [schoolToday, schoolTomorrow, schoolAfterTomorrow].filter((date) =>
      isDemoMode || isSubstitutionDateAllowed(date, dateRange)
    ),
    [dateRange, isDemoMode, schoolToday, schoolTomorrow, schoolAfterTomorrow]
  );
  const formattedSelectedDate = formatLongDate(selectedDate);
  const selectedDateKey = formatDateForApi(selectedDate);
  const isCountLoading = isLoading || !resolvedDateKey || resolvedDateKey !== selectedDateKey;
  const resultsMotionKey = `${selectedDate.toISOString()}-${scope}-${searchQuery}-${filteredVisibleSubstitutions.length}`;
  const loadingSkeleton = Array.from({ length: 3 });

  return (
    <div className="grid gap-6">
      <section className="motion-enter relative overflow-hidden rounded-3xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] shadow-sm">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(1100px_300px_at_0%_0%,rgb(var(--color-primary)/0.14),transparent_70%),radial-gradient(900px_300px_at_100%_10%,rgb(var(--color-secondary)/0.14),transparent_75%)]" />
        <div className="relative space-y-5 p-5 md:p-7">
          <div className="motion-enter flex flex-wrap items-start justify-between gap-3" style={{ animationDelay: '40ms' }}>
            <div className="space-y-1 motion-fade">
              <h1 className="text-balance text-3xl font-semibold tracking-tight text-[rgb(var(--color-text))] md:text-4xl">
                {isAuthenticated
                  ? 'Vertretungsplan'
                  : 'Vertretungsplan der Friedrich-Dessauer-Schule Limburg'}
              </h1>
              <p className="text-sm uppercase tracking-[0.14em] text-[rgb(var(--color-text-secondary))]">
                Schnellansicht
              </p>
              <p className="pt-1 text-sm text-[rgb(var(--color-text-secondary))]">
                {isPersonalScope
                  ? 'Nur Änderungen, die zu deinem hinterlegten Stundenplan passen.'
                  : 'Aktuelle Vertretungen und Unterrichtsänderungen für heute und die kommenden Schultage. Wähle einen Tag und suche nach Klasse, Fach, Raum oder Lehrkraft.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" className="md:hidden" onClick={() => setIsCalendarDialogOpen(true)}>
                <CalendarDays className="mr-1 h-4 w-4" aria-hidden="true" />
                Kalender
              </Button>
            </div>
          </div>

          <button
            type="button"
            className="motion-enter w-full rounded-2xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-background)/0.75)] px-4 py-3 text-left transition-colors hover:border-[rgb(var(--color-primary)/0.35)] hover:bg-[rgb(var(--color-background)/0.92)] focus-visible:outline-2 focus-visible:outline-[rgb(var(--color-primary))] focus-visible:outline-offset-2"
            style={{ animationDelay: '85ms' }}
            onClick={() => setIsCalendarDialogOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isCalendarDialogOpen}
          >
            <p className="text-sm text-[rgb(var(--color-text-secondary))]">Ausgewähltes Datum</p>
            <p className="text-lg font-medium text-[rgb(var(--color-text))]">{formattedSelectedDate}</p>
          </button>

          {dateRange.incomplete && (
            <p className="text-sm text-[rgb(var(--color-text-secondary))]">
              Einige Schultage sind momentan nicht verfügbar.{' '}
              <button type="button" className="underline" onClick={() => router.refresh()}>Erneut laden</button>
            </p>
          )}
          {dateRange.upcoming?.[0] && !isSameDay(dateRange.today, dateRange.upcoming[0]) && (
            <p className="text-sm text-[rgb(var(--color-text-secondary))]">
              Heute ist schulfrei. Der nächste Schultag ist {formatLongDate(dateRange.upcoming[0])}.
            </p>
          )}

          <div className="motion-enter" style={{ animationDelay: '115ms' }}>
            <SearchInput value={searchQuery} onChange={handleSearchChange} />
          </div>

          <div
            className="motion-enter flex gap-2 overflow-x-auto pt-1 pb-1 [scrollbar-width:thin]"
            style={{ animationDelay: '165ms' }}
          >
            {quickDateStrip.map((date) => {
              const selected = isSameDay(date, selectedDate);
              return (
                <Button
                  key={date.toISOString()}
                  variant={selected ? 'default' : 'outline'}
                  size="sm"
                  className="motion-chip h-9 shrink-0 px-3 text-xs touch-manipulation"
                  onClick={() => setDate(date)}
                  aria-pressed={selected}
                >
                  {formatChipDate(date)}
                </Button>
              );
            })}
          </div>

        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[290px_minmax(0,1fr)]">
        <aside className="motion-enter hidden lg:block" style={{ animationDelay: '220ms' }}>
          <Card
            interactive
            className="sticky top-[88px] space-y-4 border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-4"
          >
            {isInitialDateResolved ? (
              <CalendarWidget
                selectedDate={selectedDate}
                onDateSelect={setDate}
                minDate={isDemoMode ? demoMinDate : dateRange.minDate}
                maxDate={isDemoMode ? demoMaxDate : dateRange.maxDate}
                isDateSelectable={isDemoMode ? isDemoDateAllowed : (date) => isSubstitutionDateAllowed(date, dateRange)}
                futureLimitNotice={isDemoMode ? undefined : FUTURE_LIMIT_NOTICE}
              />
            ) : null}
            {isPersonalScope && user ? <ApplePushPromoCard initialPushEnabled={user.notificationsEnabled} /> : null}
            {!isAuthenticated ? <GuestLoginPromoCard loginHref={guestLoginHref} /> : null}
          </Card>
        </aside>

        <div className="motion-enter grid content-start gap-4" style={{ animationDelay: '250ms' }}>
          {isAuthenticated ? (
            <section className="motion-fade rounded-2xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-4 md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[rgb(var(--color-text))]">Ansicht</h2>
                  <p className="mt-1 text-sm text-[rgb(var(--color-text-secondary))]">
                    {isPersonalScope
                      ? 'Nur Vertretungen passend zu deinem Stundenplan.'
                      : 'Alle Vertretungen für den ausgewählten Tag.'}
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 rounded-xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-background)/0.75)] p-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={scope === 'personal' ? 'default' : 'ghost'}
                    className="h-8 touch-manipulation"
                    onClick={() => setScopeAndSync('personal')}
                    aria-pressed={scope === 'personal'}
                  >
                    Meine Vertretungen
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={scope === 'all' ? 'default' : 'ghost'}
                    className="h-8 touch-manipulation"
                    onClick={() => setScopeAndSync('all')}
                    aria-pressed={scope === 'all'}
                  >
                    Alle Vertretungen
                  </Button>
                </div>
              </div>
              <p className="mt-3 text-xs text-[rgb(var(--color-text-secondary))]">
                Diese Auswahl bleibt im Link erhalten und kann direkt geteilt werden.
              </p>
            </section>
          ) : null}

          {isPersonalScope && user ? (
            <div className="motion-fade lg:hidden">
              <ApplePushPromoCard initialPushEnabled={user.notificationsEnabled} />
            </div>
          ) : null}

          {!isAuthenticated ? (
            <div className="motion-fade lg:hidden">
              <GuestLoginPromoCard loginHref={guestLoginHref} />
            </div>
          ) : null}

          <div className="grid min-h-[180px] content-start gap-4">
            {isPersonalScope && loadingTimetable ? (
              <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-6 md:p-8">
                <div className="mb-4 flex items-center justify-center gap-3 text-[rgb(var(--color-text-secondary))]">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>Lade Stundenplan…</span>
                </div>
                <div className="space-y-4">
                  {loadingSkeleton.map((_, index) => (
                    <div
                      key={`dashboard-timetable-loading-${index}`}
                      className="skeleton-shimmer relative overflow-hidden rounded-xl border border-[rgb(var(--color-border)/0.22)] bg-[rgb(var(--color-background)/0.7)] p-4"
                    >
                      <div className="space-y-3">
                        <div className="h-5 w-44 rounded bg-[rgb(var(--color-border)/0.18)]" />
                        <div className="h-4 w-64 rounded bg-[rgb(var(--color-border)/0.12)]" />
                        <div className="h-4 w-52 rounded bg-[rgb(var(--color-border)/0.12)]" />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {isPersonalScope && timetableError ? (
              <p
                className="rounded-md bg-[rgb(var(--color-error)/0.12)] px-3 py-2 text-sm text-[rgb(var(--color-error))]"
                aria-live="polite"
              >
                {timetableError}
              </p>
            ) : null}

            {isPersonalScope && !timetableError && !loadingTimetable && entries.length === 0 ? (
              <div className="rounded-2xl border border-[rgb(var(--color-warning)/0.35)] bg-[rgb(var(--color-warning)/0.08)] p-5">
                <p className="text-sm text-[rgb(var(--color-text))]">
                  Kein Stundenplan hinterlegt. Ohne Stundenplan sind keine personalisierten Treffer und keine
                  Push-Benachrichtigungen möglich.
                </p>
                <div className="mt-3">
                  <Link
                    href="/stundenplan/stundenplan"
                    className="text-sm font-medium text-[rgb(var(--color-primary))] hover:underline"
                  >
                    Stundenplan bearbeiten
                  </Link>
                </div>
              </div>
            ) : null}

            {(!isPersonalScope || (!loadingTimetable && !timetableError && entries.length > 0)) && (
              <>
                <div className="rounded-2xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-5 md:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-semibold tracking-tight text-[rgb(var(--color-text))]">
                        Vertretungen für {formattedSelectedDate}
                      </h2>
                      <p className="mt-1 text-sm text-[rgb(var(--color-text-secondary))]">
                        {isCountLoading ? (
                          <>
                            <span
                              aria-hidden="true"
                              className="skeleton-shimmer relative inline-block h-4 w-44 overflow-hidden rounded bg-[rgb(var(--color-border)/0.18)] align-middle"
                            />
                            <span className="sr-only">Anzahl wird geladen</span>
                          </>
                        ) : hasSearchActive ? (
                          `${filteredVisibleSubstitutions.length} von ${visibleSubstitutions.length} Einträgen sichtbar`
                        ) : isPersonalScope ? (
                          `${visibleSubstitutions.length} relevante Einträge`
                        ) : (
                          `${substitutions.length} Einträge`
                        )}
                      </p>
                    </div>
                  </div>
                  {!isCountLoading && !error && fetchedAt ? (
                    <p className="mt-2 text-xs text-[rgb(var(--color-text-secondary))]">
                      Datenstand: {lastUpdate || 'von der Quelle nicht angegeben'}.
                      {isStale ? ' Achtung: Zwischengespeicherte Daten; die Quelle ist aktuell nicht erreichbar.' : ''}
                    </p>
                  ) : null}
                </div>

                {error ? (
                  <Card className="border-[rgb(var(--color-error)/0.25)] bg-[rgb(var(--color-surface))] p-8">
                    <div className="space-y-4 text-center">
                      <div className="flex justify-center">
                        <AlertCircle className="h-10 w-10 text-[rgb(var(--color-error))]" aria-hidden="true" />
                      </div>
                      <h2 className="text-xl font-semibold text-[rgb(var(--color-text))]">Fehler beim Laden</h2>
                      <p className="mx-auto max-w-lg text-[rgb(var(--color-text-secondary))]">{error}</p>
                      <Button type="button" onClick={initialSnapshot?.substitutions.error && !isDemoMode ? () => window.location.reload() : refetch} variant="outline">
                        Erneut versuchen
                      </Button>
                    </div>
                  </Card>
                ) : isLoading ? (
                  <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-6 md:p-8">
                    <div className="mb-4 flex items-center justify-center gap-3 text-[rgb(var(--color-text-secondary))]">
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      <span>Vertretungen werden geladen…</span>
                    </div>
                    <div className="space-y-4">
                      {loadingSkeleton.map((_, index) => (
                        <div
                          key={`dashboard-substitutions-loading-${index}`}
                          className="skeleton-shimmer relative overflow-hidden rounded-xl border border-[rgb(var(--color-border)/0.22)] bg-[rgb(var(--color-background)/0.7)] p-4"
                        >
                          <div className="space-y-3">
                            <div className="h-5 w-44 rounded bg-[rgb(var(--color-border)/0.18)]" />
                            <div className="h-4 w-64 rounded bg-[rgb(var(--color-border)/0.12)]" />
                            <div className="h-4 w-52 rounded bg-[rgb(var(--color-border)/0.12)]" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                ) : metaResponse ? (
                  <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-12">
                    <div className="motion-empty-soft-pulse space-y-3 text-center">
                      <div className="flex justify-center">
                        <Calendar className="h-10 w-10 text-[rgb(var(--color-text-secondary))]" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-[rgb(var(--color-text))]">Kein Vertretungsplan verfügbar</h3>
                      <p className="mx-auto max-w-lg text-[rgb(var(--color-text-secondary))]">{metaResponse.message}</p>
                    </div>
                  </Card>
                ) : filteredVisibleSubstitutions.length > 0 ? (
                  <div key={resultsMotionKey} className="space-y-4">
                    {filteredVisibleSubstitutions.map((substitution, index) => (
                      <SubstitutionCard
                        key={`${substitution.group}-${substitution.hours}-${substitution.subject}-${index}`}
                        substitution={substitution}
                        className="motion-enter"
                      />
                    ))}
                  </div>
                ) : hasSearchActive && visibleSubstitutions.length > 0 ? (
                  <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-12">
                    <div className="motion-empty-soft-pulse space-y-3 text-center">
                      <div className="flex justify-center">
                        <Calendar className="h-10 w-10 text-[rgb(var(--color-text-secondary))]" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-[rgb(var(--color-text))]">Keine passenden Vertretungen</h3>
                      <p className="mx-auto max-w-lg text-[rgb(var(--color-text-secondary))]">
                        Mit dem aktuellen Suchbegriff wurden keine Vertretungen gefunden.
                      </p>
                    </div>
                  </Card>
                ) : substitutions.length > 0 && isPersonalScope ? (
                  <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-12">
                    <div className="motion-empty-soft-pulse space-y-3 text-center">
                      <div className="flex justify-center">
                        <Calendar className="h-10 w-10 text-[rgb(var(--color-text-secondary))]" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-[rgb(var(--color-text))]">Keine passenden Vertretungen</h3>
                      <p className="mx-auto max-w-lg text-[rgb(var(--color-text-secondary))]">
                        Für deinen Stundenplan wurden keine passenden Vertretungen gefunden.
                      </p>
                    </div>
                  </Card>
                ) : (
                  <Card className="border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-surface))] p-12">
                    <div className="motion-empty-soft-pulse space-y-3 text-center">
                      <div className="flex justify-center">
                        <Calendar className="h-10 w-10 text-[rgb(var(--color-text-secondary))]" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-[rgb(var(--color-text))]">Keine Vertretungen</h3>
                      <p className="mx-auto max-w-lg text-[rgb(var(--color-text-secondary))]">
                        Für diesen Tag sind keine Vertretungen eingetragen.
                      </p>
                    </div>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <Dialog open={isCalendarDialogOpen} onOpenChange={setIsCalendarDialogOpen}>
        <DialogContent className="max-w-[calc(100%-1.5rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Datum wählen</DialogTitle>
            <DialogDescription>Schnell zu einem anderen Tag wechseln.</DialogDescription>
          </DialogHeader>
          {isInitialDateResolved ? (
            <CalendarWidget
              selectedDate={selectedDate}
              onDateSelect={(date) => {
                setDate(date);
                setIsCalendarDialogOpen(false);
              }}
              className="w-full"
              minDate={isDemoMode ? demoMinDate : dateRange.minDate}
              maxDate={isDemoMode ? demoMaxDate : dateRange.maxDate}
              isDateSelectable={isDemoMode ? isDemoDateAllowed : (date) => isSubstitutionDateAllowed(date, dateRange)}
              futureLimitNotice={isDemoMode ? undefined : FUTURE_LIMIT_NOTICE}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
