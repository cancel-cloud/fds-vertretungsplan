import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateForApi } from '@/lib/utils';
import { DashboardClient } from '@/components/stundenplan/dashboard-client';

const mocks = vi.hoisted(() => ({
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  router: {
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  },
  captureMock: vi.fn(),
  substitutionsMock: vi.fn(),
  calendarMock: vi.fn(),
  eligibleMock: vi.fn(() => true),
  standaloneMock: vi.fn(() => false),
  dismissedMock: vi.fn(() => false),
  pathname: '/stundenplan/dashboard',
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  usePathname: () => mocks.pathname,
  useSearchParams: () => ({
    get: (key: string) => mocks.searchParams.get(key),
    toString: () => mocks.searchParams.toString(),
  }),
}));

vi.mock('@/hooks/use-substitutions', () => ({
  useSubstitutions: (date: Date) => {
    mocks.substitutionsMock(date);
    return {
      substitutions: [],
      isLoading: false,
      error: null,
      metaResponse: null,
      resolvedDateKey: '20260216',
      refetch: vi.fn(),
    };
  },
}));

vi.mock('@/hooks/use-substitution-polling', () => ({
  useSubstitutionPolling: vi.fn(),
}));

vi.mock('@/components/calendar-widget', () => ({
  CalendarWidget: (props: { onDateSelect: (date: Date) => void; minDate?: Date; maxDate?: Date }) => {
    mocks.calendarMock(props);
    const { onDateSelect } = props;
    return (
      <div>
        <p>Kalender-Widget</p>
        <button type="button" onClick={() => onDateSelect(new Date(2026, 1, 17))}>
          Datum im Kalender wählen
        </button>
      </div>
    );
  },
}));

vi.mock('@/providers/posthog-provider', () => ({
  usePostHogContext: () => ({
    capture: mocks.captureMock,
    isFeatureEnabled: vi.fn(),
    getFlagNumber: vi.fn(),
    featureFlagsReady: true,
    deviceId: 'test-device',
  }),
}));

vi.mock('@/lib/apple-device', () => ({
  getPushPromoPlatformState: () => (mocks.eligibleMock() ? 'desktop_supported' : 'unsupported'),
  getBrowserDisplayName: () => 'Safari',
  isStandaloneDisplayMode: mocks.standaloneMock,
}));

vi.mock('@/lib/promo-dismissal', () => ({
  isApplePushPromoDismissed: mocks.dismissedMock,
  dismissApplePushPromo: vi.fn(),
}));

const createJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('DashboardClient Apple push promo integration', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-02-16T12:00:00Z'));
    vi.clearAllMocks();
    mocks.router.push = mocks.routerPush;
    mocks.router.replace = mocks.routerReplace;
    mocks.eligibleMock.mockReturnValue(true);
    mocks.standaloneMock.mockReturnValue(false);
    mocks.dismissedMock.mockReturnValue(false);
    mocks.pathname = '/stundenplan/dashboard';
    mocks.searchParams = new URLSearchParams();
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    ['20260223', new Date(2026, 1, 18)],
    ['20260201', new Date(2026, 1, 12)],
  ])('clamps a direct date link %s before loading substitutions', (date, expected) => {
    mocks.searchParams = new URLSearchParams(`date=${date}`);
    render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    expect(mocks.substitutionsMock.mock.calls.every(([selected]) => selected.getTime() === expected.getTime())).toBe(true);
    expect(mocks.routerReplace).toHaveBeenCalledWith(expect.stringContaining(`date=${formatDateForApi(expected)}`), { scroll: false });
  });

  it('supplies the same date limits to desktop and dialog calendars', () => {
    render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    fireEvent.click(screen.getByRole('button', { name: /ausgewähltes datum/i }));
    expect(mocks.calendarMock.mock.calls.length).toBeGreaterThan(1);
    for (const [props] of mocks.calendarMock.mock.calls) {
      expect(props.minDate).toEqual(new Date(2026, 1, 12));
      expect(props.maxDate).toEqual(new Date(2026, 1, 18));
    }
  });

  it.each([false, true])('uses the personal snapshot without refetching (entries: %s)', (filled) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<DashboardClient initialScope="personal" isAuthenticated initialSnapshot={{
      dateKey: '20260216',
      todayKey: '20260216',
      substitutions: {
        dateKey: '20260216', data: null, error: null, status: 200,
        fetchedAt: new Date().toISOString(), isStale: false,
      },
      entries: filled ? [{
        weekday: 'MON', startPeriod: 1, duration: 1, subjectCode: 'MAT',
        teacherCode: 'AB', room: null, weekMode: 'ALL',
      }] : [],
      user: {
        id: 'u1', email: 'test@example.com', role: 'USER', onboardingCompletedAt: null,
        onboardingSkippedAt: null, notificationsEnabled: false, notificationLookaheadSchoolDays: 1,
      },
      timetableError: null,
    }} />);
    expect(Boolean(screen.queryByText(/Kein Stundenplan hinterlegt/))).toBe(!filled);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('changes the day within a scope without a router navigation', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    mocks.routerReplace.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Di.*17\.02/ }));

    expect(replaceState).toHaveBeenLastCalledWith(null, '', expect.stringContaining('date=20260217'));
    expect(mocks.routerReplace).not.toHaveBeenCalled();
    expect(mocks.substitutionsMock.mock.lastCall?.[0]).toEqual(new Date(2026, 1, 17));
    replaceState.mockRestore();
  });

  it.each([false,true])('keeps the WebUntis window across holiday links and history (signed in: %s)', (signedIn) => {
    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
    mocks.searchParams = new URLSearchParams('date=20261228');
    const page = () => <DashboardClient isAuthenticated={signedIn} initialScope={signedIn ? 'personal' : 'all'} initialSnapshot={{
      todayKey:'20261225', dateKey:'20270113', schoolDays:[20261221,20261222,20270113,20270114,20270115],
      entries:[], user:null, timetableError:null,
      substitutions:{dateKey:'20270113',data:null,error:null,status:200,isStale:false,fetchedAt:new Date().toISOString()},
    }} />;
    const view=render(page());
    expect(screen.getByText(/Heute ist schulfrei/)).toBeInTheDocument();
    for(const day of [13,14,15]) expect(screen.getByRole('button',{name:new RegExp(day+'[.]01')})).toBeInTheDocument();
    expect(mocks.routerReplace).toHaveBeenCalledWith(expect.stringContaining('date=20270113'),{scroll:false});
    for(const date of ['20270115','20261222','20261228','20270114']){
      mocks.searchParams.set('date',date);
      view.rerender(page());
      expect(formatDateForApi(mocks.substitutionsMock.mock.lastCall![0])).toBe(date==='20261228'?'20270113':date);
    }
  });

  it.each([-86400, 86400, -5, 5])('anchors midnight to server time with %i seconds of device skew', skew => {
    const server = Date.parse('2026-02-16T22:59:58Z');
    const device = server + skew * 1000;
    vi.setSystemTime(device);
    const snapshot = {
      todayKey:'20260216',dateKey:'20260216',schoolDays:[20260212,20260213,20260216,20260217,20260218],
      entries:[],user:null,timetableError:null,
      substitutions:{dateKey:'20260216',data:null,error:null,status:200,isStale:false,fetchedAt:new Date(server).toISOString()},
    };
    render(<DashboardClient isAuthenticated={false} initialScope="all" initialSnapshot={snapshot}/>);
    fireEvent.focus(window);
    expect(mocks.router.refresh).not.toHaveBeenCalled();
    vi.setSystemTime(device + 3000);
    fireEvent.focus(window);
    vi.setSystemTime(device + 63000);
    fireEvent.focus(window);
    fireEvent(document,new Event('visibilitychange'));
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed day selected and offers only verified dates until refresh', () => {
    mocks.searchParams.set('date','20260217');
    const view = render(<DashboardClient isAuthenticated={false} initialScope="all" initialSnapshot={{
      todayKey:'20260216',dateKey:'20260217',schoolDays:[20260216,20260218],calendarIncomplete:true,
      entries:[],user:null,timetableError:null,
      substitutions:{dateKey:'20260217',data:null,error:'Nicht verfügbar',status:503,isStale:false,fetchedAt:new Date().toISOString()},
    }}/>);
    expect(mocks.substitutionsMock).toHaveBeenLastCalledWith(new Date(2026,1,17));
    expect(mocks.routerReplace).not.toHaveBeenCalled();
    expect(screen.queryByRole('button',{name:/Di.*17[.]02/})).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Erneut laden'));
    expect(mocks.router.refresh).toHaveBeenCalledOnce();
    view.rerender(<DashboardClient isAuthenticated={false} initialScope="all" initialSnapshot={{
      todayKey:'20260216',dateKey:'20260217',schoolDays:[20260212,20260213,20260216,20260217,20260218],
      entries:[],user:null,timetableError:null,
      substitutions:{dateKey:'20260217',data:null,error:null,status:200,isStale:false,fetchedAt:new Date().toISOString()},
    }}/>);
    expect(screen.getByRole('button',{name:/Di.*17[.]02/})).toBeInTheDocument();
    expect(screen.queryByText('Erneut laden')).not.toBeInTheDocument();
  });

  it('offers Monday through Wednesday on a weekend', () => {
    vi.setSystemTime(new Date('2026-02-14T12:00:00Z'));
    render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    expect(screen.getByRole('button', { name: /Mo.*16\.02/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Di.*17\.02/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mi.*18\.02/ })).toBeInTheDocument();
  });

  it('refreshes an open tab after Berlin midnight and stops loading the expired past day', () => {
    vi.setSystemTime(new Date('2026-02-16T22:59:00Z'));
    mocks.searchParams = new URLSearchParams('date=20260212');
    render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    expect(mocks.substitutionsMock).toHaveBeenLastCalledWith(new Date(2026, 1, 12));
    vi.setSystemTime(new Date('2026-02-16T23:01:00Z'));
    fireEvent.focus(window);
    expect(mocks.substitutionsMock).toHaveBeenLastCalledWith(new Date(2026, 1, 13));
    expect(mocks.calendarMock).toHaveBeenLastCalledWith(expect.objectContaining({
      minDate: new Date(2026, 1, 13),
      maxDate: new Date(2026, 1, 19),
    }));
  });

  it('preserves the fixed demo range', () => {
    render(<DashboardClient initialScope="all" isAuthenticated={false} isDemoMode />);
    expect(mocks.calendarMock).toHaveBeenLastCalledWith(expect.objectContaining({
      minDate: new Date(2026, 1, 9),
      maxDate: new Date(2026, 1, 23),
    }));
  });

  const renderDashboard = (notificationsEnabled: boolean) => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/me')) {
        return createJsonResponse({
          user: {
            id: 'u1',
            email: 'test@example.com',
            role: 'USER',
            onboardingCompletedAt: '2026-02-01T00:00:00.000Z',
            onboardingSkippedAt: null,
            notificationsEnabled,
            notificationLookaheadSchoolDays: 1,
          },
        });
      }

      if (url.includes('/api/timetable')) {
        return createJsonResponse({
          entries: [
            {
              id: 'entry-1',
              weekday: 'MON',
              startPeriod: 1,
              duration: 1,
              subjectCode: 'MATH',
              teacherCode: 'AB',
              room: '101',
              weekMode: 'ALL',
            },
          ],
        });
      }

      return createJsonResponse({});
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<DashboardClient initialScope="personal" isAuthenticated />);
    return fetchMock;
  };

  it('shows promo when push is disabled', async () => {
    const fetchMock = renderDashboard(false);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.getAllByText('Push Notifications').length).toBeGreaterThan(0);
    });
  });

  it('hides promo when push is already enabled', async () => {
    const fetchMock = renderDashboard(true);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.queryByText('Push Notifications')).not.toBeInTheDocument();
    });
  });

  it('hides promo for unsupported users', async () => {
    mocks.eligibleMock.mockReturnValue(false);
    const fetchMock = renderDashboard(false);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.queryByText('Push Notifications')).not.toBeInTheDocument();
    });
  });

  it('opens the calendar dialog from the desktop date trigger', async () => {
    renderDashboard(false);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /ausgewähltes datum/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('Datum wählen')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Datum im Kalender wählen' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('keeps guests out of the personal empty state and normalizes personal scope in the URL', async () => {
    mocks.searchParams = new URLSearchParams('scope=personal');
    const fetchMock = vi.fn(async () => createJsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(<DashboardClient initialScope="all" isAuthenticated={false} />);

    await waitFor(() => {
      expect(mocks.routerReplace).toHaveBeenCalledWith('/stundenplan/dashboard?scope=all', { scroll: false });
    });

    expect(screen.queryByText(/Kein Stundenplan hinterlegt/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Stundenplan bearbeiten' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('builds the guest login promo from the current route and query', () => {
    mocks.searchParams = new URLSearchParams('date=20260218&search=Bio');
    vi.stubGlobal('fetch', vi.fn(async () => createJsonResponse({})));

    render(<DashboardClient initialScope="all" isAuthenticated={false} />);

    const loginLinks = screen.getAllByRole('link', { name: 'Zum Login' });
    expect(
      loginLinks.every(
        (link) =>
          link.getAttribute('href') ===
          '/stundenplan/login?next=%2Fstundenplan%2Fdashboard%3Fdate%3D20260218%26search%3DBio'
      )
    ).toBe(true);
  });

  it('keeps guest quick-date navigation on public scope after normalization', async () => {
    mocks.searchParams = new URLSearchParams('scope=personal');
    vi.stubGlobal('fetch', vi.fn(async () => createJsonResponse({})));

    render(<DashboardClient initialScope="all" isAuthenticated={false} />);

    const [chip] = await screen.findAllByRole('button', { name: /\d{2}\.\d{2}/ });
    fireEvent.click(chip);

    await waitFor(() => {
      expect(mocks.routerReplace).toHaveBeenLastCalledWith(expect.stringContaining('scope=all'), { scroll: false });
    });
  });

  it('does not roll back active typing when a stale search URL update arrives', () => {
    mocks.searchParams = new URLSearchParams('search=Bio');
    vi.stubGlobal('fetch', vi.fn(async () => createJsonResponse({})));

    const { rerender } = render(<DashboardClient initialScope="all" isAuthenticated={false} />);
    const searchInput = screen.getByPlaceholderText('Klasse, Fach, Raum oder Lehrer suchen...');

    fireEvent.change(searchInput, { target: { value: 'Biology' } });
    expect(searchInput).toHaveValue('Biology');

    mocks.searchParams = new URLSearchParams('search=Biol');
    rerender(<DashboardClient initialScope="all" isAuthenticated={false} />);

    expect(searchInput).toHaveValue('Biology');
  });
});
