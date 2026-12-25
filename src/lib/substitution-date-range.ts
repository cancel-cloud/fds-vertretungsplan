import {
  addSchoolDays,
  isSchoolDay,
  normalizeToSchoolDay,
  startOfLocalDay,
  parseDateParam,
} from '@/lib/date-utils';

export const SUBSTITUTION_PAST_SCHOOL_DAYS = 2;
export const SUBSTITUTION_FUTURE_SCHOOL_DAYS = 2;

// Dates here represent Berlin calendar days, using local Date fields for the UI.
export function getSubstitutionDateRange(
  now = new Date(),
  schoolDays?: number[],
  incomplete = false
) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const part = (type: string) =>
    Number(parts.find((value) => value.type === type)!.value);
  const today = new Date(part('year'), part('month') - 1, part('day'));
  const days = schoolDays?.map((key) => parseDateParam(String(key))!);
  const upcoming = days?.filter((day) => day >= today);
  return {
    today,
    days,
    incomplete,
    upcoming,
    minDate: days?.[0] ?? addSchoolDays(today, -SUBSTITUTION_PAST_SCHOOL_DAYS),
    maxDate:
      days?.at(-1) ??
      addSchoolDays(
        normalizeToSchoolDay(today),
        SUBSTITUTION_FUTURE_SCHOOL_DAYS
      ),
  };
}

type SubstitutionDateRange = ReturnType<typeof getSubstitutionDateRange>;

export function isSubstitutionDateAllowed(
  date: Date,
  range = getSubstitutionDateRange()
): boolean {
  const day = startOfLocalDay(date);
  if (range.days) return range.days.some((candidate) => +candidate === +day);
  return isSchoolDay(day) && day >= range.minDate && day <= range.maxDate;
}

export function clampSubstitutionDate(
  date: Date,
  range: SubstitutionDateRange = getSubstitutionDateRange()
): Date {
  if (range.incomplete) {
    const base = range.upcoming?.[0];
    const requested = startOfLocalDay(date);
    return base && requested >= range.today && requested <= base ? base : requested;
  }
  const day = normalizeToSchoolDay(date);
  if (range.days)
    return range.days.find((candidate) => candidate >= day) ?? range.maxDate;
  if (day < range.minDate) return new Date(range.minDate);
  if (day > range.maxDate) return new Date(range.maxDate);
  return day;
}
