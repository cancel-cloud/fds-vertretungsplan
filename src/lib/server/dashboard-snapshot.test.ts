import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDashboardSnapshot } from './dashboard-snapshot';

const mocks = vi.hoisted(() => ({
  response: vi.fn(),
  entries: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/lib/server/substitution-response', () => ({
  getSubstitutionResponse: mocks.response,
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { timetableEntry: { findMany: mocks.entries } },
}));
vi.mock('@/lib/push-service', () => ({ getLastPushTarget: mocks.push }));

const user = {
  id: 'user-1',
  email: 'private@example.com',
  role: 'USER' as const,
  onboardingCompletedAt: new Date('2026-01-01'),
  onboardingSkippedAt: null,
  notificationsEnabled: false,
  notificationLookaheadSchoolDays: 2,
};
const options = () => ({
  user: null,
  scope: 'all' as const,
  params: {},
  headers: new Headers({ 'x-forwarded-for': '192.0.2.7' }),
  demoMode: false,
});

describe('request-specific dashboard snapshot', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T10:00:00Z'));
    vi.clearAllMocks();
    mocks.response.mockResolvedValue(
      Response.json({
        type: 'substitution',
        date: 20261130,
        rows: [],
        lastUpdate: '09:55',
      })
    );
    mocks.entries.mockResolvedValue([]);
    mocks.push.mockResolvedValue({ targetDate: 20261201 });
  });
  afterEach(() => vi.useRealTimers());

  it('loads guest data through the existing response service, forwarding rate-limit identity', async () => {
    const result = await loadDashboardSnapshot(options());
    expect(result.dateKey).toBe('20261130');
    expect(result.substitutions.data?.type).toBe('substitution');
    const req = mocks.response.mock.calls[0][0];
    expect(req.nextUrl.searchParams.get('date')).toBe('20261130');
    expect(req.headers.get('x-forwarded-for')).toBe('192.0.2.7');
    expect(mocks.entries).not.toHaveBeenCalled();
    expect(result.user).toBeNull();
  });

  it('clamps a requested date to the permitted school-day range', async () => {
    const result = await loadDashboardSnapshot({
      ...options(),
      params: { date: '20270101' },
    });
    expect(result.dateKey).toBe('20261202');
  });

  it('uses the configured demo range instead of the live school-day range', async () => {
    mocks.response.mockResolvedValue(
      Response.json({ type: 'substitution', date: 20260217, rows: [] })
    );
    const result = await loadDashboardSnapshot({
      ...options(),
      demoMode: true,
      params: { date: '20260217' },
    });
    expect(result.dateKey).toBe('20260217');
    expect(result.substitutions.status).toBe(200);
  });

  it('loads only the signed-in user timetable and serializes no credentials', async () => {
    const userWithCredentials = { ...user, passwordHash: 'NEVER_SERIALIZE' };
    const result = await loadDashboardSnapshot({
      ...options(),
      user: userWithCredentials,
      scope: 'personal',
    });
    expect(mocks.entries).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        select: expect.any(Object),
      })
    );
    expect(result.user?.id).toBe('user-1');
    expect(JSON.stringify(result)).not.toContain('NEVER_SERIALIZE');
  });

  it('does not query a personal timetable for authenticated all scope', async () => {
    await loadDashboardSnapshot({ ...options(), user, scope: 'all' });
    expect(mocks.entries).not.toHaveBeenCalled();
  });

  it('resolves a personal push target before fetching the initial day', async () => {
    const result = await loadDashboardSnapshot({
      ...options(),
      user,
      scope: 'personal',
      params: { fromPush: '1' },
    });
    expect(mocks.push).toHaveBeenCalledWith('user-1');
    expect(result.dateKey).toBe('20261201');
  });

  it('preserves errors instead of treating unavailable data as an empty day', async () => {
    mocks.response.mockResolvedValue(
      Response.json({ error: 'Nicht erreichbar' }, { status: 503 })
    );
    const result = await loadDashboardSnapshot(options());
    expect(result.substitutions.status).toBe(503);
    expect(result.substitutions.error).toBe('Nicht erreichbar');
    expect(result.substitutions.data).toBeNull();
  });

  it('bounds initial rendering when the source does not respond', async () => {
    mocks.response.mockReturnValue(new Promise(() => {}));
    const pending = loadDashboardSnapshot(options());
    await vi.advanceTimersByTimeAsync(8_000);
    const result = await pending;
    expect(result.substitutions.status).toBe(503);
    expect(result.substitutions.error).toBeTruthy();
  });

  it('preserves rate-limit retry guidance', async () => {
    mocks.response.mockResolvedValue(
      Response.json(
        { error: 'Zu viele Anfragen' },
        { status: 429, headers: { 'Retry-After': '30' } }
      )
    );
    const result = await loadDashboardSnapshot(options());
    expect(result.substitutions.status).toBe(429);
    expect(result.substitutions.retryAfter).toBe('30');
  });

  it.each(['personal','all'] as const)('adopts the returned calendar and row date together for %s', async scope => {
    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
    const schoolDays = [20261221,20261222,20270113,20270114,20270115];
    mocks.response.mockResolvedValue(Response.json({type:'substitution',date:20270113,rows:[],schoolDays}));
    const result = await loadDashboardSnapshot({...options(),user:scope==='personal'?user:null,scope});
    expect(result).toMatchObject({todayKey:'20261225',dateKey:'20270113',schoolDays,substitutions:{dateKey:'20270113',data:{date:20270113}}});
  });

  it('keeps an unavailable requested date even outside the fallback weekday window', async () => {
    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
    mocks.response.mockResolvedValue(Response.json({
      date:20270114,schoolDays:[20270113,20270115],calendarIncomplete:true,error:'Nicht verfügbar',
    }, {status:503}));
    const snapshot=await loadDashboardSnapshot({...options(),params:{date:'20270114'}});
    expect(snapshot).toMatchObject({calendarIncomplete:true,dateKey:'20270114',schoolDays:[20270113,20270115],
      substitutions:{dateKey:'20270114',status:503,error:'Nicht verfügbar',data:null}});
  });

  it('rejects a source payload for a different day', async () => {
    mocks.response.mockResolvedValue(
      Response.json({ type: 'substitution', date: 20261201, rows: [] })
    );
    const result = await loadDashboardSnapshot(options());
    expect(result.substitutions.status).toBe(503);
    expect(result.substitutions.error).toContain('anderen Datum');
    expect(result.substitutions.data).toBeNull();
  });

  it('marks stale fallback data explicitly', async () => {
    mocks.response.mockResolvedValue(
      Response.json(
        { type: 'substitution', date: 20261130, rows: [] },
        { headers: { 'X-Data-Source': 'stale-cache' } }
      )
    );
    expect((await loadDashboardSnapshot(options())).substitutions.isStale).toBe(
      true
    );
  });

  it('keeps timetable failures separate from empty personalized results', async () => {
    mocks.entries.mockRejectedValue(new Error('database unavailable'));
    const result = await loadDashboardSnapshot({
      ...options(),
      user,
      scope: 'personal',
    });
    expect(result.timetableError).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain('database unavailable');
  });
});
