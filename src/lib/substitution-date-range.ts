import { addSchoolDays, isSchoolDay, normalizeToSchoolDay, startOfLocalDay } from '@/lib/date-utils';

export const SUBSTITUTION_PAST_SCHOOL_DAYS = 2;
export const SUBSTITUTION_FUTURE_SCHOOL_DAYS = 2;

// Dates here represent Berlin calendar days, using local Date fields for the UI.
export function getSubstitutionDateRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((value) => value.type === type)!.value);
  const today = new Date(part('year'), part('month') - 1, part('day'));
  return {
    today,
    minDate: addSchoolDays(today, -SUBSTITUTION_PAST_SCHOOL_DAYS),
    maxDate: addSchoolDays(today, SUBSTITUTION_FUTURE_SCHOOL_DAYS),
  };
}

type SubstitutionDateRange = ReturnType<typeof getSubstitutionDateRange>;

export function isSubstitutionDateAllowed(date: Date, range = getSubstitutionDateRange()): boolean {
  const day = startOfLocalDay(date);
  return isSchoolDay(day) && day >= range.minDate && day <= range.maxDate;
}

export function clampSubstitutionDate(date: Date, range: SubstitutionDateRange = getSubstitutionDateRange()): Date {
  const day = normalizeToSchoolDay(date);
  if (day < range.minDate) return new Date(range.minDate);
  if (day > range.maxDate) return new Date(range.maxDate);
  return day;
}
