import { describe, expect, it, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { config, middleware } from '@/middleware';

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
}));

vi.mock('next-auth/jwt', () => ({
  getToken: mocks.getToken,
}));

describe('middleware matcher', () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

  it.each(['/x7k9m2/e/', '/x7k9m2/static/array.js', '/api/substitutions', '/api/substitutions?date=20260216'])(
    'skips %s',
    (url) => expect(matches(url)).toBe(false)
  );

  it.each([
    '/',
    '/impressum',
    '/stundenplan/dashboard',
    '/stundenplan/admin',
    '/api/me',
    '/api/substitutions/unknown',
    '/api/substitutionsx',
    '/x7k9m2',
    '/sw.js',
  ])('runs for %s', (url) => expect(matches(url)).toBe(true));
});

describe('middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getToken.mockResolvedValue(null);
  });

  it('allows guests to access /stundenplan/dashboard so the page can fall back to lite view', async () => {
    const request = new NextRequest(
      'http://localhost:3000/stundenplan/dashboard?date=20260317&scope=personal'
    );

    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('still redirects guests away from protected stundenplan pages', async () => {
    const request = new NextRequest(
      'http://localhost:3000/stundenplan/settings'
    );

    const response = await middleware(request);

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/stundenplan/login');
  });
  it('rewrites only Markdown homepage requests and varies both representations', async () => {
    const md = await middleware(
      new NextRequest('https://fds.devbrew.dev/?date=20261130', {
        headers: { Accept: 'text/markdown' },
      })
    );
    expect(md.headers.get('x-middleware-rewrite')).toBe(
      'https://fds.devbrew.dev/agent/plan?date=20261130'
    );
    expect(md.headers.get('Vary')).toContain('Accept');
    expect(md.headers.get('Content-Security-Policy')).toContain(
      "default-src 'self'"
    );
    const html = await middleware(
      new NextRequest('https://fds.devbrew.dev/', {
        headers: { Accept: 'text/html, text/markdown;q=0.5' },
      })
    );
    expect(html.headers.get('x-middleware-rewrite')).toBeNull();
    expect(html.headers.get('Vary')).toContain('Accept');
  });

  it('preserves RSC requests and authentication checks', async () => {
    const rsc = await middleware(
      new NextRequest('https://fds.devbrew.dev/', {
        headers: { Accept: 'text/markdown', RSC: '1' },
      })
    );
    expect(rsc.headers.get('x-middleware-rewrite')).toBeNull();
    const privatePage = await middleware(
      new NextRequest('https://fds.devbrew.dev/stundenplan/settings', {
        headers: { Accept: 'text/markdown' },
      })
    );
    expect(privatePage.status).toBe(307);
  });
});
