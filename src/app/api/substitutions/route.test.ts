import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/analytics/posthog-server', () => ({
  captureServerEvent: vi.fn().mockResolvedValue(undefined),
}));

const getStoredDemoDatasetMock = vi.fn();

vi.mock('@/lib/demo-substitutions', () => ({
  getStoredDemoDataset: getStoredDemoDatasetMock,
  getDemoRowsForDate: (
    dataset: { days?: Record<string, unknown[]> },
    dateNumber: number
  ) => dataset.days?.[String(dateNumber)] ?? [],
  buildDemoDatasetMissingMessage: () => 'Demo-Daten sind noch nicht erzeugt.',
}));

const originalEnv = { ...process.env };

describe('api/substitutions route', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2025-02-10T12:00:00Z'));
    vi.resetModules();
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.UNTIS_BASE_URL;
    delete process.env.UNTIS_SCHOOL;
    delete process.env.APP_MODE;
    getStoredDemoDatasetMock.mockResolvedValue(null);
  });

  afterEach(() => vi.useRealTimers());

  it.each(['20250231', '20251301', 'invalid'])(
    'rejects disallowed date %s before fetching',
    async (date) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const { GET } = await import('@/app/api/substitutions/route');
      const response = await GET(
        new NextRequest(`http://localhost/api/substitutions?date=${date}`)
      );
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  const calendar = (days: number[]) => {
    const upstream = vi.fn(async (_url: string, init: RequestInit) => {
      const { date, dateOffset } = JSON.parse(String(init.body));
      const index = days.findIndex((day) => day >= date);
      return Response.json({
        payload: {
          date: days[index + dateOffset],
          rows: [],
          showingNextDate: false,
        },
      });
    });
    vi.stubGlobal('fetch', upstream);
    return upstream;
  };

  it('limits date and offset requests to the resolved window and rechecks at Berlin midnight', async () => {
    const upstream = calendar([
      20250206, 20250207, 20250210, 20250211, 20250212, 20250213,
    ]);
    const { GET } = await import('./route');
    const request = (query: string) =>
      GET(new NextRequest('http://localhost/api/substitutions?' + query));
    vi.setSystemTime(new Date('2025-02-10T22:59:50Z'));
    expect((await request('date=20250206')).status).toBe(200);
    expect((await request('date=20250205')).status).toBe(400);
    expect((await request('dateOffset=3')).status).toBe(400);
    expect((await (await request('date=20250209')).json()).date).toBe(20250210);
    expect(upstream).toHaveBeenCalledTimes(5);
    vi.setSystemTime(new Date('2025-02-10T23:00:01Z'));
    expect((await request('date=20250206')).status).toBe(400);
  });

  it.each([
    ['2026-12-25', [20261221, 20261222, 20270113, 20270114, 20270115]],
    ['2026-12-05', [20261203, 20261204, 20261207, 20261208, 20261209]],
    ['2026-05-14', [20260512, 20260513, 20260518, 20260519, 20260520]],
    ['2026-05-13', [20260511, 20260512, 20260513, 20260515, 20260518]],
  ] as const)(
    'uses only returned dates on %s including empty plans',
    async (today, days) => {
      vi.setSystemTime(new Date(today + 'T12:00:00Z'));
      const upstream = calendar([...days]);
      const { GET } = await import('./route');
      for (const date of [Number(today.replaceAll('-', '')), ...days]) {
        const response = await GET(
          new NextRequest(
            'http://localhost/api/substitutions?window=1&date=' + date
          )
        );
        expect(await response.json()).toMatchObject({
          date: days.find((day) => day >= date),
          schoolDays: days,
          rows: [],
        });
      }
      expect(upstream).toHaveBeenCalledTimes(5);
    }
  );

  const keys = [20250206, 20250207, 20250210, 20250211, 20250212];
  const windowRequest = (date = keys[2]) =>
    new NextRequest('http://localhost/api/substitutions?window=1&date=' + date);

  describe.each([-2, -1, 1, 2])('missing offset %i', (offset) => {
    it.each(['timeout', 'import', 'invalid'])(
      'isolates %s and recovers on refresh',
      async (failure) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2025-02-10T12:00Z'));
        let recovered = false;
        vi.stubGlobal(
          'fetch',
          vi.fn(async (_url: string, init: RequestInit) => {
            const { dateOffset } = JSON.parse(String(init.body));
            if (!recovered && dateOffset === offset) {
              if (failure === 'timeout')
                throw new DOMException('timeout', 'TimeoutError');
              return Response.json({
                payload: {
                  date: keys[2],
                  rows: [],
                  importInProgress: failure === 'import',
                },
              });
            }
            return Response.json({
              payload: { date: keys[2 + dateOffset], rows: [] },
            });
          })
        );
        const { GET } = await import('./route');
        const request = async (date?: number) => {
          const result = GET(windowRequest(date));
          await vi.advanceTimersByTimeAsync(500);
          return result;
        };
        const missing = keys[2 + offset];
        const first = await request();
        expect(first.status).toBe(200);
        expect(await first.json()).toMatchObject({
          date: keys[2],
          calendarIncomplete: true,
          schoolDays: keys.filter((key) => key !== missing),
        });
        const explicit = await request(missing);
        expect(explicit.status).toBe(503);
        expect(await explicit.json()).toMatchObject({
          date: missing,
          calendarIncomplete: true,
          error: expect.any(String),
        });
        recovered = true;
        const refreshed = await (await request(missing)).json();
        expect(refreshed).toMatchObject({ date: missing, schoolDays: keys });
        expect(refreshed.calendarIncomplete).toBeUndefined();
      }
    );
  });

  it('returns the ready base within 1.5 seconds even when all neighbours hang', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-02-10T12:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) =>
        JSON.parse(String(init.body)).dateOffset
          ? new Promise<Response>(() => {})
          : Response.json({ payload: { date: keys[2], rows: [] } })
      )
    );
    const { GET } = await import('./route');
    const pending = GET(windowRequest());
    await vi.advanceTimersByTimeAsync(1500);
    expect(await (await pending).json()).toMatchObject({
      date: keys[2],
      calendarIncomplete: true,
      schoolDays: [keys[2]],
    });
  });

  it('keeps the last school day when the next school year is unavailable', async () => {
    vi.setSystemTime(new Date('2026-06-26T12:00Z'));
    calendar([20260624, 20260625, 20260626]);
    const { GET } = await import('./route');
    const result = await GET(windowRequest(20260626));
    expect(await result.json()).toMatchObject({
      date: 20260626,
      calendarIncomplete: true,
      schoolDays: [20260624, 20260625, 20260626],
    });
    expect((await GET(windowRequest(20260629))).status).toBe(503);
  });

  it('does not interpret an import as an empty plan or holiday', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          payload: { importInProgress: true, rows: [], date: 20270113 },
        })
      )
    );
    const { GET } = await import('./route');
    expect(
      (await GET(new NextRequest('http://localhost/api/substitutions'))).status
    ).toBe(503);
  });

  it('validates UNTIS_BASE_URL domain and protocol', async () => {
    const { resolveBaseUrl } = await import(
      '@/app/api/substitutions/route-utils'
    );

    process.env.UNTIS_BASE_URL = 'http://example.com';
    expect(() => resolveBaseUrl('school')).toThrow(
      'UNTIS_BASE_URL must use HTTPS'
    );

    process.env.UNTIS_BASE_URL = 'https://example.com';
    expect(() => resolveBaseUrl('school')).toThrow(
      'UNTIS_BASE_URL must target https://*.webuntis.com'
    );
  });

  it('caches successful responses', async () => {
    const payload = {
      payload: {
        date: 20250210,
        rows: [
          {
            data: [
              '1',
              '07:45-08:30',
              '10A',
              'MAT',
              'A101',
              'ABC',
              'Entfall',
              '',
            ],
            cssClasses: [],
            cellClasses: {},
            group: '10A',
          },
        ],
        lastUpdate: 'now',
      },
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest(
      'http://localhost/api/substitutions?date=20250210'
    );
    const first = await GET(req);
    const second = await GET(req);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shares one upstream request between concurrent cache misses', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(
        JSON.stringify({ payload: { date: 20250210, rows: [] } }),
        {
          headers: { 'content-type': 'application/json' },
        }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        GET(new NextRequest('http://localhost/api/substitutions?date=20250210'))
      )
    );

    expect(responses.map((response) => response.status)).toEqual([
      200, 200, 200, 200, 200,
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('pauses upstream retries while serving stale data, then recovers', async () => {
    const createSuccess = () =>
      new Response(JSON.stringify({ payload: { date: 20250210, rows: [] } }), {
        headers: { 'content-type': 'application/json' },
      });
    const fetchMock = vi.fn().mockImplementation(async () => createSuccess());
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    const request = () =>
      GET(new NextRequest('http://localhost/api/substitutions?date=20250210'));
    await request();

    fetchMock.mockImplementation(
      async () => new Response('{}', { status: 400 })
    );
    vi.setSystemTime(new Date('2025-02-10T12:00:31Z'));
    expect((await request()).headers.get('X-Data-Source')).toBe('stale-cache');
    expect((await request()).headers.get('X-Data-Source')).toBe('stale-cache');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementation(async () => createSuccess());
    vi.setSystemTime(new Date('2025-02-10T12:01:02Z'));
    expect((await request()).headers.get('X-Data-Source')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not serve a stale entry that expired during the refresh', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ payload: { date: 20250210, rows: [] } })
      )
      .mockImplementationOnce(async () => {
        vi.setSystemTime(new Date('2025-02-10T12:30:01Z'));
        return new Response('{}', { status: 400 });
      });
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    const request = () =>
      GET(new NextRequest('http://localhost/api/substitutions?date=20250210'));
    expect((await request()).status).toBe(200);
    vi.setSystemTime(new Date('2025-02-10T12:29:59Z'));
    expect((await request()).ok).toBe(false);
  });

  it('retries a timed out upstream request and reports 503', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(
      new NextRequest('http://localhost/api/substitutions?date=20250210')
    );

    expect(response.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('returns meta response without raw upstream config', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ schoolName: 'test-school' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest(
      'http://localhost/api/substitutions?date=20250210'
    );
    const response = await GET(req);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('meta');
    expect(json.config).toBeUndefined();
  });

  it('enforces rate limiting with retry-after header', async () => {
    const payload = {
      payload: {
        date: 20250210,
        rows: [],
        lastUpdate: null,
      },
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    let lastResponse: Response | null = null;
    for (let index = 0; index < 61; index += 1) {
      const req = new NextRequest(
        'http://localhost/api/substitutions?date=20250210',
        {
          headers: { 'x-real-ip': '1.1.1.1' },
        }
      );
      lastResponse = await GET(req);
    }

    expect(lastResponse?.status).toBe(429);
    expect(lastResponse?.headers.get('Retry-After')).toBeTruthy();
  });

  it('returns 503 on upstream availability failures', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: 'upstream down' }), {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest(
      'http://localhost/api/substitutions?date=20250210'
    );
    const response = await GET(req);
    const json = await response.json();

    expect(response.status).toBe(503);
    expect(json.error).toContain('nicht erreichbar');
  });

  it('retries on transient network errors and eventually succeeds', async () => {
    const successPayload = {
      payload: {
        date: 20250210,
        rows: [],
        lastUpdate: 'now',
      },
    };

    const networkError = Object.assign(new TypeError('Network error'), {
      code: 'ECONNRESET',
    });

    const fetchMock = vi
      .fn()
      // First call: simulate a network error (e.g. ECONNRESET / TypeError from fetch)
      .mockRejectedValueOnce(networkError)
      // Second call: successful response
      .mockResolvedValueOnce(
        new Response(JSON.stringify(successPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest(
      'http://localhost/api/substitutions?date=20250210'
    );
    const response = await GET(req);

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.date).toBe(20250210);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns 503 after exhausting retries on persistent network errors', async () => {
    const networkError = Object.assign(
      new TypeError('Persistent network error'),
      { code: 'ETIMEDOUT' }
    );
    const fetchMock = vi.fn().mockRejectedValue(networkError);

    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest(
      'http://localhost/api/substitutions?date=20250210'
    );
    const response = await GET(req);
    const json = await response.json();

    expect(response.status).toBe(503);
    expect(json.error).toContain('nicht erreichbar');
    expect(fetchMock).toHaveBeenCalledTimes(3); // Should retry 3 times (UPSTREAM_MAX_ATTEMPTS)
  });

  it('serves demo dataset rows in demo mode without upstream fetch', async () => {
    process.env.APP_MODE = 'demo';
    getStoredDemoDatasetMock.mockResolvedValue({
      generatedAt: '2026-02-16T12:00:00.000Z',
      days: {
        '20260216': [
          {
            data: [
              '1',
              '07:45-08:30',
              'DEMO',
              'MAT',
              'R1',
              'ABCD',
              'Vertretung',
              'Demo',
            ],
            cssClasses: [],
            cellClasses: {},
            group: 'DEMO',
          },
        ],
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(
      new NextRequest('http://localhost/api/substitutions?date=20260216')
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('substitution');
    expect(json.rows).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 400 for out-of-range demo dates', async () => {
    process.env.APP_MODE = 'demo';

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(
      new NextRequest('http://localhost/api/substitutions?date=20260301')
    );
    const json = await response.json();

    expect(response.status).toBe(400);
    expect(json.error).toContain('Demo-Modus');
  });

  it('returns meta response in demo mode when dataset is missing', async () => {
    process.env.APP_MODE = 'demo';
    getStoredDemoDatasetMock.mockResolvedValue(null);

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(
      new NextRequest('http://localhost/api/substitutions?date=20260216')
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('meta');
    expect(json.message).toContain('Demo-Daten');
  });
});
