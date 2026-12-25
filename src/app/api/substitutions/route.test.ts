import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/analytics/posthog-server', () => ({
  captureServerEvent: vi.fn().mockResolvedValue(undefined),
}));

const getStoredDemoDatasetMock = vi.fn();

vi.mock('@/lib/demo-substitutions', () => ({
  getStoredDemoDataset: getStoredDemoDatasetMock,
  getDemoRowsForDate: (dataset: { days?: Record<string, unknown[]> }, dateNumber: number) =>
    dataset.days?.[String(dateNumber)] ?? [],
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

  it.each(['20250205', '20250213', '20250209', '20250231', '20251301'])('rejects disallowed date %s before fetching', async (date) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(new NextRequest(`http://localhost/api/substitutions?date=${date}`));
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks offset requests against the same date window', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(new NextRequest('http://localhost/api/substitutions?dateOffset=3'));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not serve a formerly allowed cached day after Berlin midnight', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ payload: { date: 20250206, rows: [] } }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    vi.setSystemTime(new Date('2025-02-10T22:59:50Z'));
    const req = new NextRequest('http://localhost/api/substitutions?date=20250206');
    const first = await GET(req);
    expect(first.status).toBe(200);
    expect(first.headers.get('Vercel-CDN-Cache-Control')).toBe('public, s-maxage=9');
    vi.setSystemTime(new Date('2025-02-10T23:00:01Z'));
    expect((await GET(req)).status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('validates UNTIS_BASE_URL domain and protocol', async () => {
    const { resolveBaseUrl } = await import('@/app/api/substitutions/route-utils');

    process.env.UNTIS_BASE_URL = 'http://example.com';
    expect(() => resolveBaseUrl('school')).toThrow('UNTIS_BASE_URL must use HTTPS');

    process.env.UNTIS_BASE_URL = 'https://example.com';
    expect(() => resolveBaseUrl('school')).toThrow('UNTIS_BASE_URL must target https://*.webuntis.com');
  });

  it('caches successful responses', async () => {
    const payload = {
      payload: {
        date: 20250210,
        rows: [
          {
            data: ['1', '07:45-08:30', '10A', 'MAT', 'A101', 'ABC', 'Entfall', ''],
            cssClasses: [],
            cellClasses: {},
            group: '10A',
          },
        ],
        lastUpdate: 'now',
      },
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
    const first = await GET(req);
    const second = await GET(req);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(first.headers.get('Vercel-CDN-Cache-Control')).toBe('public, s-maxage=30');

    vi.setSystemTime(new Date('2025-02-10T12:00:20Z'));
    const aged = await GET(req);
    expect(aged.headers.get('Vercel-CDN-Cache-Control')).toBe('public, s-maxage=10');
  });

  it.each([
    { rows: [] },
    { date: 20250211, rows: [] },
    { date: 20250210, importInProgress: true, rows: [] },
  ])('does not cache incomplete or fallback days: %o', async (payload) => {
    const upstream = vi.fn(async () => Response.json({ payload }));
    vi.stubGlobal('fetch', upstream);
    const { GET } = await import('@/app/api/substitutions/route');
    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
    for (const response of [await GET(req), await GET(req)]) {
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.has('Vercel-CDN-Cache-Control')).toBe(false);
    }
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('shares only canonical dates and never copies request identity into responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ payload: { date: 20250210, rows: [] } })));
    const { GET } = await import('@/app/api/substitutions/route');
    const base = 'http://localhost/api/substitutions';
    const response = await GET(new NextRequest(base + '?date=20250210', {
      headers: { cookie: 'session=private-value', 'x-device-id': 'private-value' },
    }));
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(await response.text()).not.toContain('private-value');
    for (const query of ['', '?dateOffset=0', '?date=20250210&date=20250211']) {
      const other = await GET(new NextRequest(base + query));
      expect(other.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('shares one upstream request between concurrent cache misses', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(JSON.stringify({ payload: { date: 20250210, rows: [] } }), {
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => GET(new NextRequest('http://localhost/api/substitutions?date=20250210')))
    );

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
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
    const request = () => GET(new NextRequest('http://localhost/api/substitutions?date=20250210'));
    await request();

    fetchMock.mockImplementation(async () => new Response('{}', { status: 400 }));
    vi.setSystemTime(new Date('2025-02-10T12:00:31Z'));
    const stale = await request();
    expect(stale.headers.get('X-Data-Source')).toBe('stale-cache');
    expect(stale.headers.get('Cache-Control')).toBe('no-store');
    expect(stale.headers.has('Vercel-CDN-Cache-Control')).toBe(false);
    expect((await request()).headers.get('X-Data-Source')).toBe('stale-cache');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementation(async () => createSuccess());
    vi.setSystemTime(new Date('2025-02-10T12:01:02Z'));
    expect((await request()).headers.get('X-Data-Source')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not serve a stale entry that expired during the refresh', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ payload: { date: 20250210, rows: [] } }))
      .mockImplementationOnce(async () => {
        vi.setSystemTime(new Date('2025-02-10T12:30:01Z'));
        return new Response('{}', { status: 400 });
      });
    vi.stubGlobal('fetch', fetchMock);
    const { GET } = await import('@/app/api/substitutions/route');
    const request = () => GET(new NextRequest('http://localhost/api/substitutions?date=20250210'));
    expect((await request()).status).toBe(200);
    vi.setSystemTime(new Date('2025-02-10T12:29:59Z'));
    expect((await request()).ok).toBe(false);
  });

  it('retries a timed out upstream request and reports 503', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(new NextRequest('http://localhost/api/substitutions?date=20250210'));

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

    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
    const response = await GET(req);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('meta');
    expect(json.config).toBeUndefined();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBeNull();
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
      const req = new NextRequest('http://localhost/api/substitutions?date=20250210', {
        headers: { 'x-real-ip': '1.1.1.1' },
      });
      lastResponse = await GET(req);
    }

    expect(lastResponse?.status).toBe(429);
    expect(lastResponse?.headers.get('Retry-After')).toBeTruthy();
  });

  it('returns 503 on upstream availability failures', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ error: 'upstream down' }), {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
    const response = await GET(req);
    const json = await response.json();

    expect(response.status).toBe(503);
    expect(json.error).toContain('nicht erreichbar');
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBeNull();
  });

  it('retries on transient network errors and eventually succeeds', async () => {
    const successPayload = {
      payload: {
        date: 20250210,
        rows: [],
        lastUpdate: 'now',
      },
    };

    const networkError = Object.assign(new TypeError('Network error'), { code: 'ECONNRESET' });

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

    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
    const response = await GET(req);

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.date).toBe(20250210);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns 503 after exhausting retries on persistent network errors', async () => {
    const networkError = Object.assign(new TypeError('Persistent network error'), { code: 'ETIMEDOUT' });
    const fetchMock = vi.fn().mockRejectedValue(networkError);

    vi.stubGlobal('fetch', fetchMock);

    const { GET } = await import('@/app/api/substitutions/route');

    const req = new NextRequest('http://localhost/api/substitutions?date=20250210');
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
            data: ['1', '07:45-08:30', 'DEMO', 'MAT', 'R1', 'ABCD', 'Vertretung', 'Demo'],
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
    const response = await GET(new NextRequest('http://localhost/api/substitutions?date=20260216'));
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('substitution');
    expect(json.rows).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 400 for out-of-range demo dates', async () => {
    process.env.APP_MODE = 'demo';

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(new NextRequest('http://localhost/api/substitutions?date=20260301'));
    const json = await response.json();

    expect(response.status).toBe(400);
    expect(json.error).toContain('Demo-Modus');
  });

  it('returns meta response in demo mode when dataset is missing', async () => {
    process.env.APP_MODE = 'demo';
    getStoredDemoDatasetMock.mockResolvedValue(null);

    const { GET } = await import('@/app/api/substitutions/route');
    const response = await GET(new NextRequest('http://localhost/api/substitutions?date=20260216'));
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json.type).toBe('meta');
    expect(json.message).toContain('Demo-Daten');
  });
});
