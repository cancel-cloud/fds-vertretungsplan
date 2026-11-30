import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  snapshot: vi.fn(),
  bootstrap: vi.fn(),
  admin: vi.fn(),
  onboard: vi.fn(),
}));
vi.mock('@/lib/stundenplan-page-guards', () => ({
  getOptionalSignedInUser: mocks.user,
  redirectIfBootstrapAdminRegistrationRequired: mocks.bootstrap,
  redirectIfAdminSetupRequired: mocks.admin,
  redirectIfOnboardingIncomplete: mocks.onboard,
}));
vi.mock('@/lib/server/dashboard-snapshot', async (original) => ({
  ...(await original<typeof import('@/lib/server/dashboard-snapshot')>()),
  loadDashboardSnapshot: mocks.snapshot,
}));
const snapshot = {
  dateKey: '20261130',
  entries: [],
  timetableError: null,
  substitutions: {
    status: 200,
    data: { type: 'substitution', date: 20261130, rows: [] },
    error: null,
    isStale: false,
    fetchedAt: '2026-11-30T10:00:00Z',
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue(null);
  mocks.snapshot.mockResolvedValue(snapshot);
});
describe('homepage Markdown handler', () => {
  it('returns a non-cacheable Markdown representation with Vary: Accept', async () => {
    const response = await GET(
      new NextRequest('https://fds.devbrew.dev/agent/plan', {
        headers: { accept: 'text/markdown' },
      })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/markdown');
    expect(response.headers.get('Vary')).toContain('Accept');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.text()).toContain('# FDS Vertretungsplan');
    expect(mocks.snapshot).toHaveBeenCalledWith(
      expect.objectContaining({ user: null, scope: 'all' })
    );
  });
  it('retains the signed-in personal default and onboarding checks', async () => {
    const user = { id: 'user-1', role: 'USER' };
    mocks.user.mockResolvedValue(user);
    await GET(new NextRequest('https://fds.devbrew.dev/agent/plan'));
    expect(mocks.admin).toHaveBeenCalledWith(user);
    expect(mocks.onboard).toHaveBeenCalledWith(user);
    expect(mocks.snapshot).toHaveBeenCalledWith(
      expect.objectContaining({ user, scope: 'personal' })
    );
  });
  it('honors all scope for a signed-in user', async () => {
    mocks.user.mockResolvedValue({ id: 'user-1', role: 'USER' });
    await GET(new NextRequest('https://fds.devbrew.dev/agent/plan?scope=all'));
    expect(mocks.snapshot).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'all' })
    );
  });
  it('uses the first repeated query value, matching the HTML page', async () => {
    mocks.user.mockResolvedValue({ id: 'user-1', role: 'USER' });
    await GET(
      new NextRequest(
        'https://fds.devbrew.dev/agent/plan?scope=personal&scope=all&date=20261130&date=20261201'
      )
    );
    expect(mocks.snapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'personal',
        params: expect.objectContaining({ date: ['20261130', '20261201'] }),
      })
    );
  });

  it('preserves source error status and marks unavailable personal data as an error', async () => {
    mocks.snapshot.mockResolvedValue({
      ...snapshot,
      substitutions: {
        ...snapshot.substitutions,
        status: 503,
        data: null,
        error: 'Quelle nicht erreichbar',
      },
    });
    expect(
      (await GET(new NextRequest('https://fds.devbrew.dev/agent/plan'))).status
    ).toBe(503);
    mocks.snapshot.mockResolvedValue({
      ...snapshot,
      timetableError: 'Persönliche Daten konnten nicht geladen werden.',
    });
    expect(
      (await GET(new NextRequest('https://fds.devbrew.dev/agent/plan'))).status
    ).toBe(503);
  });
});
