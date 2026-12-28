import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const sendPushMessageMock = vi.fn();
const getPushAppNameMock = vi.fn(() => 'FDS Vertretungsplan');
const isPushWindowMock = vi.fn(() => true);
const fetchUntisRowsMock = vi.fn();
const verifyQstashSignatureMock = vi.fn();

const userFindManyMock = vi.fn();
const notificationStateFindManyMock = vi.fn();
const notificationStateDeleteManyMock = vi.fn();
const notificationStateUpsertMock = vi.fn();
const notificationFingerprintCreateManyMock = vi.fn();
const pushSubscriptionDeleteManyMock = vi.fn();

vi.mock('@/lib/push', () => ({
  sendPushMessage: sendPushMessageMock,
  getPushAppName: getPushAppNameMock,
  isPushWindow: isPushWindowMock,
}));

vi.mock('@/lib/substitution-fetcher', () => ({
  fetchUntisRows: fetchUntisRowsMock,
  toUntisDateNumber: (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return Number.parseInt(`${year}${month}${day}`, 10);
  },
}));

vi.mock('@/lib/qstash', () => ({
  verifyQstashSignature: verifyQstashSignatureMock,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: userFindManyMock,
    },
    notificationState: {
      findMany: notificationStateFindManyMock,
      deleteMany: notificationStateDeleteManyMock,
      upsert: notificationStateUpsertMock,
    },
    notificationFingerprint: {
      createMany: notificationFingerprintCreateManyMock,
    },
    pushSubscription: {
      deleteMany: pushSubscriptionDeleteManyMock,
    },
  },
}));

const originalEnv = { ...process.env };

const createRow = (subject: string, teacher: string) => ({
  data: ['1', '07:45-08:30', '10A', subject, 'A101', teacher, 'Vertretung', ''],
  cssClasses: [],
  cellClasses: {},
  group: '10A',
});

const createUser = (options?: { includeDesktop?: boolean }) => ({
  id: 'user-1',
  email: 'lukas@devbrew.dev',
  notificationsEnabled: true,
  notificationLookaheadSchoolDays: 2,
  timetableEntries: [
    {
      id: 'entry-tue',
      weekday: 'TUE',
      startPeriod: 1,
      duration: 1,
      subjectCode: 'MAT',
      teacherCode: 'ABC',
      room: null,
      weekMode: 'ALL',
    },
    {
      id: 'entry-wed',
      weekday: 'WED',
      startPeriod: 1,
      duration: 1,
      subjectCode: 'MAT',
      teacherCode: 'ABC',
      room: null,
      weekMode: 'ALL',
    },
  ],
  pushSubscriptions: [
    ...(options?.includeDesktop
      ? [
          {
            endpoint: 'https://fcm.googleapis.com/fcm/send/desktop-1',
            p256dh: 'desktop-p256dh',
            auth: 'desktop-auth',
          },
        ]
      : []),
    {
      endpoint: 'https://web.push.apple.com/ios-endpoint-1',
      p256dh: 'ios-p256dh',
      auth: 'ios-auth',
    },
  ],
});

const createMondayOnlyUser = () => ({
  id: 'user-mon',
  email: 'demo@example.com',
  notificationsEnabled: true,
  notificationLookaheadSchoolDays: 1,
  timetableEntries: [
    {
      id: 'entry-mon',
      weekday: 'MON',
      startPeriod: 1,
      duration: 1,
      subjectCode: 'MAT',
      teacherCode: 'ABC',
      room: null,
      weekMode: 'ALL',
    },
  ],
  pushSubscriptions: [
    {
      endpoint: 'https://web.push.apple.com/ios-endpoint-1',
      p256dh: 'ios-p256dh',
      auth: 'ios-auth',
    },
  ],
});

const createRequest = (query: string) =>
  new NextRequest(`http://localhost/api/internal/push/dispatch${query}`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-secret',
      'Content-Type': 'application/json',
    },
  });

const createGetRequest = (query: string) =>
  new NextRequest(`http://localhost/api/internal/push/dispatch${query}`, {
    method: 'GET',
    headers: {
      authorization: 'Bearer test-secret',
    },
  });

describe('api/internal/push/dispatch route', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-02-16T10:00:00.000Z'));

    process.env = { ...originalEnv };
    process.env.PUSH_CRON_SECRET = 'test-secret';
    process.env.PUSH_INCLUDE_PAYLOAD = 'true';
    process.env.APP_TIMEZONE = 'Europe/Berlin';
    Object.assign(process.env, { NODE_ENV: 'test' });

    verifyQstashSignatureMock.mockResolvedValue(true);
    sendPushMessageMock.mockResolvedValue({ ok: true });
    notificationStateFindManyMock.mockResolvedValue([]);
    notificationStateDeleteManyMock.mockResolvedValue({ count: 0 });
    notificationStateUpsertMock.mockResolvedValue({});
    notificationFingerprintCreateManyMock.mockResolvedValue({ count: 0 });
    pushSubscriptionDeleteManyMock.mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    process.env = { ...originalEnv };
  });

  const mockDays = async (respond: (date: number) => Response) => {
    delete process.env.APP_MODE;
    const { fetchUntisRowsForDate } = await import('@/lib/untis-client');
    fetchUntisRowsMock.mockImplementation(fetchUntisRowsForDate);
    const upstream = vi.fn(async (_url: string, init: RequestInit) =>
      respond(JSON.parse(String(init.body)).date)
    );
    vi.stubGlobal('fetch', upstream);
    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    return { POST, upstream };
  };

  const expectNoChanges = () => {
    expect(notificationStateFindManyMock).not.toHaveBeenCalled();
    expect(notificationStateDeleteManyMock).not.toHaveBeenCalled();
    expect(notificationStateUpsertMock).not.toHaveBeenCalled();
    expect(notificationFingerprintCreateManyMock).not.toHaveBeenCalled();
    expect(pushSubscriptionDeleteManyMock).not.toHaveBeenCalled();
    expect(sendPushMessageMock).not.toHaveBeenCalled();
  };

  it.each([
    ['timeout', 'timeout'],
    ['missing', 'invalid day payload'],
    ['http', 'HTTP 400'],
  ])('aborts the entire batch on %s even with one ready day', async (failure, reason) => {
    userFindManyMock.mockResolvedValue([createUser()]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { POST, upstream } = await mockDays((date) => {
      if (date <= 20260217) return Response.json({ payload: { date, rows: [createRow('MAT', 'ABC')] } });
      if (failure === 'timeout') throw new DOMException('slow', 'TimeoutError');
      if (failure === 'http') return Response.json({ error: 'private' }, { status: 400 });
      return Response.json({});
    });
    const pending = POST(createRequest(''));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).status).toBe(503);
    expect(upstream).toHaveBeenCalledTimes(failure === 'timeout' ? 6 : 4);
    expect(log).toHaveBeenCalledWith('Push dispatch failed:', reason);
    expectNoChanges();
  });

  it.each(['', '?force=1&sendUnchanged=1'])('skips the holiday fallback in both modes %s', async (query) => {
    vi.setSystemTime(new Date('2026-12-25T18:00:00Z'));
    const log = vi.spyOn(console, 'info');
    userFindManyMock.mockResolvedValue([createMondayOnlyUser()]);
    const { POST, upstream } = await mockDays(() =>
      Response.json({ payload: { date: 20270113, rows: [createRow('MAT', 'ABC')] } })
    );
    const response = await POST(createRequest(query));
    expect(JSON.parse(String(upstream.mock.calls[0][1].body)).date).toBe(20261225);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      skippedDays: { differentDate: 1, importInProgress: 0 },
      notificationsSent: 0,
    });
    expect(JSON.parse(log.mock.calls[0][1])).toMatchObject({ skipped: 'no-school-today', notificationsSent: 0 });
    expectNoChanges();
  });

  it.each(['fallback', 'import'])('does nothing when every day is %s', async (kind) => {
    userFindManyMock.mockResolvedValue([createUser()]);
    const { POST } = await mockDays(() => Response.json({
      payload: kind === 'fallback' ? { date: 20270113, rows: [] } : { importInProgress: true },
    }));
    const response = await POST(createRequest(''));
    expect(response.status).toBe(200);
    expect((await response.json()).skippedDays).toEqual({
      differentDate: kind === 'fallback' ? 1 : 0,
      importInProgress: kind === 'import' ? 1 : 0,
    });
    expectNoChanges();
  });

  it('processes only the ready day alongside a fallback and an import', async () => {
    // Production currently caps lookahead at two days. Exercise three outcomes together.
    const state = await import('@/lib/notification-state');
    vi.spyOn(state, 'getNotificationSchoolDays').mockReturnValue(
      [17, 18, 19].map((day) => new Date(2026, 1, day))
    );
    const log = vi.spyOn(console, 'info');
    userFindManyMock.mockResolvedValue([createUser()]);
    const { POST } = await mockDays((date) => Response.json({
      payload: {
        date: date === 20260218 ? 20270113 : date,
        importInProgress: date === 20260219,
        rows: [createRow('MAT', 'ABC')],
      },
    }));
    const response = await POST(createRequest(''));
    expect(response.status).toBe(200);
    const skippedDays = { differentDate: 1, importInProgress: 1 };
    expect(await response.json()).toMatchObject({ skippedDays, notificationsSent: 1 });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toBe('Push dispatch finished:');
    expect(JSON.parse(log.mock.calls[0][1])).toMatchObject({ mode: 'delta', skippedDays, notificationsSent: 1, users: 1 });
    expect(notificationStateFindManyMock.mock.calls[0][0].where.targetDate.in).toEqual([20260217]);
    expect(notificationStateDeleteManyMock).not.toHaveBeenCalled();
    expect(notificationStateUpsertMock).toHaveBeenCalledTimes(1);
    expect(notificationStateUpsertMock.mock.calls[0][0].create.targetDate).toBe(20260217);
    expect(notificationFingerprintCreateManyMock).toHaveBeenCalledTimes(1);
    expect(notificationFingerprintCreateManyMock.mock.calls[0][0].data[0].targetDate).toBe(20260217);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
  });

  it('summarizes only available days and skips users with no available day', async () => {
    const log = vi.spyOn(console, 'info');
    userFindManyMock.mockResolvedValue([createMondayOnlyUser(), createUser()]);
    const { POST } = await mockDays((date) => Response.json({
      payload: { date, importInProgress: date === 20260217, rows: [createRow('MAT', 'ABC')] },
    }));
    const response = await POST(createRequest('?force=1&sendUnchanged=1&userEmail=student@example.com&userId=user-1'));
    expect(await response.json()).toMatchObject({
      skippedDays: { differentDate: 0, importInProgress: 1 },
      summaryUsersAttempted: 1,
      summaryTotalMatches: 1,
    });
    expect(JSON.parse(log.mock.calls[0][1])).toMatchObject({ mode: 'forced-summary', notificationsSent: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/student@example\.com|user-1/);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    expect(sendPushMessageMock.mock.calls[0][1].url).toContain('date=20260218');
    expect(notificationStateFindManyMock).not.toHaveBeenCalled();
  });

  it.each([
    ['2026-12-25',20270113], ['2027-01-12',20270113],
    ['2026-05-14',20260515], ['2026-05-15',20260518],
  ])('stays silent on %s', async (instant, next) => {
    vi.setSystemTime(new Date(instant+'T05:00:00Z'));
    userFindManyMock.mockResolvedValue([createUser()]);
    const {POST,upstream}=await mockDays(()=>Response.json({payload:{date:next,rows:[]}}));
    expect(await (await POST(createRequest(''))).json()).toMatchObject({skipped:'no-school-today',notificationsSent:0});
    expect(upstream).toHaveBeenCalledTimes(1);
    expectNoChanges();
  });

  it.each([
    ['2026-12-22',20261223,20270113,[]],
    ['2027-01-13',20270112,20270113,[20270113,20270114,20270115]],
    ['2027-01-14',0,0,[20270115,20270118]],
    ['2026-05-13',20260514,20260515,[]],
    ['2026-05-15',20260514,20260515,[20260515,20260518,20260519]],
    ['2026-05-18',20260515,20260518,[20260518,20260519,20260520]],
    ['2026-12-04',0,0,[20261207,20261208]],
    ['2026-12-07',0,0,[20261208,20261209]],
  ] as const)('limits the 06:00 run on %s to the contiguous school week',async (instant,from,to,expected)=>{
    vi.setSystemTime(new Date(instant+'T06:00:00+01:00'));
    userFindManyMock.mockResolvedValue([createUser()]);
    notificationStateFindManyMock.mockResolvedValue([{userId:'user-1',targetDate:20261225,lastFingerprint:'old'}]);
    const {POST}=await mockDays(date=>Response.json({payload:{
      date:date>=from && date<to?to:date,rows:date===20270113?[createRow('MAT','ABC')]:[],
    }}));
    const response=await POST(createRequest(''));
    expect(response.status).toBe(200);
    expect(notificationStateFindManyMock.mock.calls[0]?.[0].where.targetDate.in ?? []).toEqual(expected);
    expect(notificationStateDeleteManyMock).not.toHaveBeenCalled();
    if(instant==='2027-01-13'){
      expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
      expect(sendPushMessageMock.mock.calls[0][1].url).toContain('date=20270113');
      notificationStateFindManyMock.mockResolvedValue([notificationStateUpsertMock.mock.calls[0][0].create]);
      await POST(createRequest(''));
      expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    }else expect(sendPushMessageMock).not.toHaveBeenCalled();
  });

  it('reports an outage during the break without touching state',async()=>{
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'));
    userFindManyMock.mockResolvedValue([createUser()]);
    const {POST}=await mockDays(()=>Response.json({}));
    expect((await POST(createRequest(''))).status).toBe(503);
    expectNoChanges();
  });

  it('clears prior state for a genuinely empty day with the requested date', async () => {
    userFindManyMock.mockResolvedValue([createMondayOnlyUser()]);
    notificationStateFindManyMock.mockResolvedValue([{ userId: 'user-mon', targetDate: 20260217, lastFingerprint: 'old' }]);
    const { POST } = await mockDays((date) => Response.json({ payload: { date, rows: [] } }));
    expect((await POST(createRequest(''))).status).toBe(200);
    expect(notificationStateDeleteManyMock).toHaveBeenCalledWith({
      where: { userId: 'user-mon', targetDate: 20260217 },
    });
    expect(sendPushMessageMock).not.toHaveBeenCalled();
  });

  it('force summary sends one push even when there are no relevant substitutions', async () => {
    userFindManyMock.mockResolvedValue([createUser()]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(
      createRequest('?force=1&sendUnchanged=1&userEmail=lukas@devbrew.dev&device=ios')
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe('forced-summary');
    expect(body.notificationsSent).toBe(1);
    expect(body.summaryUsersSent).toBe(1);
    expect(body.summaryNoMatchUsers).toBe(1);
    expect(body.summaryTotalMatches).toBe(0);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    expect(sendPushMessageMock.mock.calls[0][1]?.body).toContain('Keine relevanten Vertretungen');
  });

  it('force summary sends one aggregated push with total match count', async () => {
    userFindManyMock.mockResolvedValue([createUser()]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [createRow('MAT', 'ABC')],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&sendUnchanged=1&device=ios'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe('forced-summary');
    expect(body.notificationsSent).toBe(1);
    expect(body.summaryTotalMatches).toBe(2);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    expect(sendPushMessageMock.mock.calls[0][1]?.body).toContain('Du hast 2 relevante Vertretung');
  });

  it('force summary in demo mode includes today in lookahead window', async () => {
    process.env.APP_MODE = 'demo';
    userFindManyMock.mockResolvedValue([createMondayOnlyUser()]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [createRow('MAT', 'ABC')],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&sendUnchanged=1&device=ios'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe('forced-summary');
    expect(body.summaryTotalMatches).toBe(1);
    expect(body.summaryNoMatchUsers).toBe(0);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    expect(sendPushMessageMock.mock.calls[0][1]?.url).toContain('date=20260216');
  });

  it('force summary with device=ios only targets apple endpoints', async () => {
    userFindManyMock.mockResolvedValue([createUser({ includeDesktop: true })]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&sendUnchanged=1&device=ios'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.notificationsSent).toBe(1);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(1);
    expect(sendPushMessageMock.mock.calls[0][0].endpoint).toContain('web.push.apple.com');
  });

  it('force summary does not mutate notification state tables', async () => {
    userFindManyMock.mockResolvedValue([createUser()]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&sendUnchanged=1&device=ios'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe('forced-summary');
    expect(notificationStateFindManyMock).not.toHaveBeenCalled();
    expect(notificationStateDeleteManyMock).not.toHaveBeenCalled();
    expect(notificationStateUpsertMock).not.toHaveBeenCalled();
    expect(notificationFingerprintCreateManyMock).not.toHaveBeenCalled();
  });

  it('removes stale push subscriptions when a delivery endpoint is no longer valid', async () => {
    userFindManyMock.mockResolvedValue([createUser({ includeDesktop: true })]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [],
    }));
    sendPushMessageMock.mockImplementation(async (subscription: { endpoint: string }) =>
      subscription.endpoint.includes('desktop')
        ? { ok: false, remove: true, statusCode: 410, reason: 'gone' }
        : { ok: true }
    );

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&sendUnchanged=1&device=all'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.notificationsSent).toBe(1);
    expect(pushSubscriptionDeleteManyMock).toHaveBeenCalledWith({
      where: {
        endpoint: {
          in: ['https://fcm.googleapis.com/fcm/send/desktop-1'],
        },
        userId: 'user-1',
      },
    });
  });

  it('keeps delta mode behavior unchanged when sendUnchanged is not set', async () => {
    userFindManyMock.mockResolvedValue([createUser()]);
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date:
        date.getFullYear() * 10000 +
        (date.getMonth() + 1) * 100 +
        date.getDate(),
      rows: [],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const response = await POST(createRequest('?force=1&userEmail=lukas@devbrew.dev&device=ios'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe('delta');
    expect(body.notificationsSent).toBe(0);
    expect(body.skippedUnchanged).toBe(2);
    expect(sendPushMessageMock).not.toHaveBeenCalled();
    expect(notificationStateFindManyMock).toHaveBeenCalledTimes(1);
  });

  it('excludes users with only skipped days from delta reconciliation', async () => {
    userFindManyMock.mockResolvedValue([createMondayOnlyUser(), createUser()]);
    const { POST } = await mockDays((date) => Response.json({
      payload: { date, importInProgress: date === 20260217, rows: [createRow('MAT', 'ABC')] },
    }));
    expect((await POST(createRequest(''))).status).toBe(200);
    expect(notificationStateFindManyMock.mock.calls[0][0].where).toEqual({
      userId: { in: ['user-1'] }, targetDate: { in: [20260218] },
    });
    expect(notificationStateUpsertMock).toHaveBeenCalledTimes(1);
    expect(notificationStateDeleteManyMock).not.toHaveBeenCalled();
  });

  it('finishes other users before a failed run retries without resending their days', async () => {
    userFindManyMock.mockResolvedValue(
      Array.from({ length: 15 }, (_, i) => ({ ...createUser(), id: String(i) }))
    );
    const { POST } = await mockDays((date) => Response.json({
      payload: { date, rows: [createRow('MAT', 'ABC')] },
    }));
    sendPushMessageMock.mockRejectedValueOnce(new Error('delivery failed'));
    await expect(POST(createRequest(''))).rejects.toThrow('delivery failed');
    const saved = notificationStateUpsertMock.mock.calls.map(([args]) => args.create);
    expect(saved).toHaveLength(28);
    expect(saved.filter((row) => row.userId === '14').map((row) => row.targetDate))
      .toEqual([20260217, 20260218]);
    notificationStateFindManyMock.mockResolvedValue(saved);
    sendPushMessageMock.mockClear();
    expect((await POST(createRequest(''))).status).toBe(200);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(2);
    expect(notificationStateUpsertMock.mock.lastCall?.[0].create.userId).toBe('0');
  });

  it('loads notification state once and keeps delta decisions per user', async () => {
    const userCount = 25;
    userFindManyMock.mockResolvedValue(
      Array.from({ length: userCount }, (_, index) => ({ ...createUser(), id: `user-${index}` }))
    );
    fetchUntisRowsMock.mockImplementation(async (date: Date) => ({
      status: 'ready',
      date: date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate(),
      rows: [createRow('MAT', 'ABC')],
    }));

    const { POST } = await import('@/app/api/internal/push/dispatch/route');
    const first = await (await POST(createRequest('?force=1'))).json();

    expect(first.usersTouched).toBe(userCount);
    expect(first.notificationsSent).toBe(userCount * 2);
    expect(notificationStateFindManyMock).toHaveBeenCalledTimes(1);

    // Everyone but user-0 has already received the current fingerprints.
    const savedStates = notificationStateUpsertMock.mock.calls
      .map(([args]) => args.create)
      .filter((state) => state.userId !== 'user-0');
    notificationStateFindManyMock.mockResolvedValue(savedStates);
    sendPushMessageMock.mockClear();

    const second = await (await POST(createRequest('?force=1'))).json();

    expect(second.usersTouched).toBe(1);
    expect(second.skippedUnchanged).toBe((userCount - 1) * 2);
    expect(sendPushMessageMock).toHaveBeenCalledTimes(2);
  });

  it('rejects GET requests with method not allowed', async () => {
    const { GET } = await import('@/app/api/internal/push/dispatch/route');
    const response = await GET(createGetRequest('?force=1'));
    const body = await response.json();

    expect(response.status).toBe(405);
    expect(body.error).toBe('Method Not Allowed');
    expect(response.headers.get('Allow')).toBe('POST');
  });
});
