import { describe, expect, it } from 'vitest';
import {
  prefersMarkdown,
  renderDashboardMarkdown,
  applicationSchema,
  serializeJsonLd,
} from './agent-content';
import type { DashboardSnapshot } from '@/types/dashboard';

const snapshot: DashboardSnapshot = {
  dateKey: '20261130',
  todayKey: '20261130',
  entries: [],
  user: null,
  timetableError: null,
  substitutions: {
    dateKey: '20261130',
    data: {
      type: 'substitution',
      date: 20261130,
      rows: [],
      lastUpdate: '09:55',
    },
    error: null,
    status: 200,
    isStale: false,
    fetchedAt: '2026-11-30T10:00:00Z',
  },
};
describe('Markdown representation', () => {
  it.each([
    ['text/markdown', true],
    ['text/html', false],
    ['*/*', false],
    [null, false],
    ['text/html;q=0.5, text/markdown;q=1', true],
    ['text/html, text/markdown;q=0.4', false],
    ['text/markdown;q=0', false],
    ['text/*;q=1, text/markdown;q=0.5', false],
    ['text/html;q=0, text/markdown;q=0.8', true],
    ['TEXT/MARKDOWN; charset=utf-8', true],
  ])('negotiates %s', (accept, expected) =>
    expect(prefersMarkdown(accept)).toBe(expected)
  );

  it('includes the selected day, source timestamp, and honest empty state', () => {
    const result = renderDashboardMarkdown(snapshot, 'all', '');
    expect(result).toContain('30. November 2026');
    expect(result).toContain('09:55');
    expect(result).toContain('Keine Vertretungen');
    expect(result).toContain('/llms.txt');
  });
  it('does not claim no substitutions when the source is unavailable', () => {
    const result = renderDashboardMarkdown(
      {
        ...snapshot,
        substitutions: {
          ...snapshot.substitutions,
          data: null,
          error: 'Quelle nicht erreichbar',
          status: 503,
        },
      },
      'all',
      ''
    );
    expect(result).toContain('Quelle nicht erreichbar');
    expect(result).not.toContain('Keine Vertretungen');
  });
  it('warns about stale fallback data', () => {
    expect(
      renderDashboardMarkdown(
        {
          ...snapshot,
          substitutions: { ...snapshot.substitutions, isStale: true },
        },
        'all',
        ''
      )
    ).toContain('Zwischengespeicherte Daten');
  });
  it('filters personal rows and escapes injected markdown and HTML', () => {
    const data = {
      type: 'substitution' as const,
      date: 20261130,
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
            '[falsch](https://evil.example) <script>evil</script>',
          ] as [string, string, string, string, string, string, string, string],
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
            'Entfall',
            'NICHT-PERSÖNLICH',
          ] as [string, string, string, string, string, string, string, string],
          group: '11B',
          cssClasses: [],
          cellClasses: {},
        },
      ],
    };
    const result = renderDashboardMarkdown(
      {
        ...snapshot,
        substitutions: { ...snapshot.substitutions, data },
        entries: [
          {
            weekday: 'MON',
            startPeriod: 1,
            duration: 1,
            subjectCode: 'Mathematik',
            teacherCode: 'MUS',
            room: '101',
            weekMode: 'ALL',
          },
        ],
      },
      'personal',
      ''
    );
    expect(result).not.toContain('NICHT-PERSÖNLICH');
    expect(result).not.toContain('[falsch](');
    expect(result).not.toContain('<script>');
    expect(
      renderDashboardMarkdown(
        { ...snapshot, substitutions: { ...snapshot.substitutions, data } },
        'all',
        'Englisch'
      )
    ).not.toContain('Mathematik');
  });
  it('serializes JSON-LD without permitting a script-closing sequence', () => {
    const value = { description: '</script><script>alert(1)</script>' };
    const serialized = serializeJsonLd(value);
    expect(serialized).not.toContain('<');
    expect(JSON.parse(serialized)).toEqual(value);
  });
  it('describes the application truthfully', () => {
    expect(applicationSchema['@type']).toBe('SoftwareApplication');
    expect(applicationSchema.url).toBe('https://fds.devbrew.dev/');
    expect(applicationSchema).not.toHaveProperty('aggregateRating');
  });
});
