import type { SubstitutionApiResponse } from '@/types';
import type { TimetableMatchEntry } from '@/lib/schedule-matching';
import type { AuthUser } from '@/types/user-system';

export interface SubstitutionSnapshot {
  dateKey: string;
  data: SubstitutionApiResponse | null;
  error: string | null;
  status: number;
  isStale: boolean;
  fetchedAt: string;
  retryAfter?: string;
}

export interface DashboardSnapshot {
  dateKey: string;
  todayKey: string;
  schoolDays?: number[];
  calendarIncomplete?: boolean;
  substitutions: SubstitutionSnapshot;
  entries: TimetableMatchEntry[];
  user: AuthUser | null;
  timetableError: string | null;
}
