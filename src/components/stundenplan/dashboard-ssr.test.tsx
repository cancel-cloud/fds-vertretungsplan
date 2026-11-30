import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DashboardClient } from './dashboard-client';
import type { DashboardSnapshot } from '@/types/dashboard';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/calendar-widget', () => ({ CalendarWidget: () => null }));
vi.mock('@/components/stundenplan/apple-push-promo-card', () => ({
  ApplePushPromoCard: () => null,
}));
vi.mock('@/lib/analytics/posthog-client', () => ({
  captureClientEvent: vi.fn(),
}));
const snapshot: DashboardSnapshot = {
  dateKey: '20261130',
  todayKey: '20261130',
  entries: [],
  user: null,
  timetableError: null,
  substitutions: {
    dateKey: '20261130',
    error: null,
    status: 200,
    isStale: false,
    fetchedAt: '2026-11-30T10:00:00Z',
    data: {
      type: 'substitution',
      date: 20261130,
      lastUpdate: '09:55',
      rows: [
        {
          data: [
            '1',
            '08:00',
            '12A',
            'Mathematik',
            '101',
            'MUS',
            'Entfall',
            'SSR-SICHTBAR',
          ],
          group: '12A',
          cssClasses: [],
          cellClasses: {},
        },
        {
          data: [
            '2',
            '09:00',
            '11B',
            'Englisch',
            '202',
            'ENG',
            'Vertretung',
            'ANDERE-KLASSE',
          ],
          group: '11B',
          cssClasses: [],
          cellClasses: {},
        },
      ],
    },
  },
};

describe('dashboard initial HTML', () => {
  it('includes actual public rows before JavaScript runs', () => {
    const html = renderToStaticMarkup(
      <DashboardClient
        initialScope="all"
        isAuthenticated={false}
        initialSnapshot={snapshot}
      />
    );
    expect(html).toContain('SSR-SICHTBAR');
    expect(html).toContain('ANDERE-KLASSE');
    expect(html).toContain('09:55');
    expect(html).not.toContain('Vertretungen werden geladen');
  });

  it('renders only personal matches for signed-in personal scope', () => {
    const personal = {
      ...snapshot,
      entries: [
        {
          weekday: 'MON' as const,
          startPeriod: 1,
          duration: 1 as const,
          subjectCode: 'Mathematik',
          teacherCode: 'MUS',
          room: '101',
          weekMode: 'ALL' as const,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <DashboardClient
        initialScope="personal"
        isAuthenticated
        initialSnapshot={personal}
      />
    );
    expect(html).toContain('SSR-SICHTBAR');
    expect(html).not.toContain('ANDERE-KLASSE');
  });
});
