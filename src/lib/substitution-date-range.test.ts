import { describe, expect, it } from 'vitest';
import { formatDateForApi } from '@/lib/utils';
import { clampSubstitutionDate, getSubstitutionDateRange, isSubstitutionDateAllowed } from '@/lib/substitution-date-range';

describe('substitution date range', () => {
  it.each([
    ['2026-11-30T12:00:00Z', '20261126', '20261202'],
    ['2026-12-04T12:00:00Z', '20261202', '20261208'],
    ['2026-12-05T12:00:00Z', '20261203', '20261208'],
    ['2026-12-06T12:00:00Z', '20261203', '20261208'],
    ['2026-12-31T12:00:00Z', '20261229', '20270104'],
  ])('allows two weekdays on each side of %s', (instant, min, max) => {
    const range = getSubstitutionDateRange(new Date(instant));
    expect(formatDateForApi(range.minDate)).toBe(min);
    expect(formatDateForApi(range.maxDate)).toBe(max);
    expect(isSubstitutionDateAllowed(range.minDate, range)).toBe(true);
    expect(isSubstitutionDateAllowed(range.maxDate, range)).toBe(true);
  });

  it('uses the Berlin date across midnight and daylight saving changes', () => {
    expect(formatDateForApi(getSubstitutionDateRange(new Date('2026-11-29T23:30:00Z')).today)).toBe('20261130');
    expect(formatDateForApi(getSubstitutionDateRange(new Date('2026-03-29T22:30:00Z')).today)).toBe('20260330');
  });

  it('rejects weekends, invalid dates, and dates outside the window', () => {
    const range = getSubstitutionDateRange(new Date('2026-11-30T12:00:00Z'));
    for (const date of [new Date(2026, 10, 25), new Date(2026, 11, 3), new Date(2026, 10, 28), new Date(NaN)]) {
      expect(isSubstitutionDateAllowed(date, range)).toBe(false);
    }
  });

  it('clamps shared links to a selectable date', () => {
    const range = getSubstitutionDateRange(new Date('2026-11-30T12:00:00Z'));
    expect(formatDateForApi(clampSubstitutionDate(new Date(2020, 0, 1), range))).toBe('20261126');
    expect(formatDateForApi(clampSubstitutionDate(new Date(2030, 0, 1), range))).toBe('20261202');
    expect(formatDateForApi(clampSubstitutionDate(new Date(2026, 10, 29), range))).toBe('20261130');
  });
});
