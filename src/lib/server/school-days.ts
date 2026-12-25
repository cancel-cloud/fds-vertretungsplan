import { isSchoolDay, parseDateParam } from '@/lib/date-utils';
import {
  buildUntisRequestPayload,
  requestUntisSubstitutionData,
  UntisUpstreamError,
} from '@/lib/untis-client';
import {
  buildSubstitutionUrl,
  resolveBaseUrl,
  resolveSchoolName,
} from '@/app/api/substitutions/route-utils';

export function schoolDate(value: number) {
  const date = Number.isInteger(value) && parseDateParam(String(value));
  if (!date || !isSchoolDay(date))
    throw new UntisUpstreamError('Invalid school date', {
      code: 'INVALID_DAY',
      retryable: true,
    });
  return date;
}

// WebUntis offsets count school days relative to the resolved base. Never
// forward a visitor's offset to the monitor or infer a holiday from row count.
export async function readSchoolDay(anchor: number, offset = 0) {
  const school = resolveSchoolName();
  const { payload } = await requestUntisSubstitutionData(
    buildSubstitutionUrl(resolveBaseUrl(school), school),
    {
      ...buildUntisRequestPayload(anchor, school),
      dateOffset: offset,
    }
  );
  if (!payload) return null;
  if (payload.importInProgress) return { status: 'import' as const };
  const { date, rows, lastUpdate } = payload;
  schoolDate(date);
  if (
    !Array.isArray(rows) ||
    (offset < 0 ? date >= anchor : offset > 0 ? date <= anchor : date < anchor)
  )
    throw new UntisUpstreamError('Invalid day payload', {
      code: 'INVALID_DAY',
      retryable: true,
    });
  return {
    status: 'ready' as const,
    date,
    rows,
    lastUpdate: lastUpdate ?? null,
  };
}
