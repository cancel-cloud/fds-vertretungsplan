'use client';

import { type KeyboardEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { startOfLocalDay, isSameDay } from '@/lib/date-utils';

interface CalendarDate {
  date: Date;
  isToday: boolean;
  isSelected: boolean;
  isOtherMonth: boolean;
  isWeekend: boolean;
  isSelectable: boolean;
}

interface CalendarWidgetProps {
  selectedDate: Date;
  onDateSelect: (date: Date) => void;
  className?: string;
  enableAdvancedFeatures?: boolean;
  minDate?: Date;
  maxDate?: Date;
  isDateSelectable?: (date: Date) => boolean;
  futureLimitNotice?: string;
}

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

const DAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const isWeekend = (date: Date) => {
  const day = date.getDay();
  return day === 0 || day === 6;
};

const normalizeSchoolDay = (date: Date, direction: 'forward' | 'backward' = 'forward') => {
  const normalized = new Date(date);

  while (isWeekend(normalized)) {
    normalized.setDate(normalized.getDate() + (direction === 'forward' ? 1 : -1));
  }

  return normalized;
};

const toDateId = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

export function CalendarWidget({
  selectedDate,
  onDateSelect,
  className = '',
  enableAdvancedFeatures = true,
  minDate,
  maxDate,
  isDateSelectable,
  futureLimitNotice,
}: CalendarWidgetProps) {
  const [viewDate, setViewDate] = useState(() => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
  const [monthMotionDirection, setMonthMotionDirection] = useState<'prev' | 'next'>('next');
  const [shouldAnimateMonth, setShouldAnimateMonth] = useState(false);
  const today = useMemo(() => startOfLocalDay(new Date()), []);
  const normalizedMinDate = useMemo(() => (minDate ? startOfLocalDay(minDate) : null), [minDate]);
  const normalizedMaxDate = useMemo(() => (maxDate ? startOfLocalDay(maxDate) : null), [maxDate]);

  const currentMonth = viewDate.getMonth();
  const currentYear = viewDate.getFullYear();

  useEffect(() => {
    const selectedMonthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    setViewDate((previous) => {
      const previousMonthStart = new Date(previous.getFullYear(), previous.getMonth(), 1);
      if (previousMonthStart.getTime() === selectedMonthStart.getTime()) {
        return previous;
      }
      return selectedMonthStart;
    });
    setShouldAnimateMonth(false);
  }, [selectedDate]);

  const canSelectDate = useCallback(
    (date: Date): boolean => {
      if (isWeekend(date)) {
        return false;
      }

      const normalized = startOfLocalDay(date);
      if (normalizedMinDate && normalized < normalizedMinDate) {
        return false;
      }

      if (normalizedMaxDate && normalized > normalizedMaxDate) {
        return false;
      }

      if (isDateSelectable && !isDateSelectable(normalized)) {
        return false;
      }

      return true;
    },
    [isDateSelectable, normalizedMaxDate, normalizedMinDate]
  );

  const calendarDates = useMemo<CalendarDate[]>(() => {
    const firstDayOfMonth = new Date(currentYear, currentMonth, 1);
    const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0);
    const startingDay = firstDayOfMonth.getDay() || 7;
    const totalDays = lastDayOfMonth.getDate();

    const dates: CalendarDate[] = [];

    const prevMonthDays = startingDay - 1;
    const prevMonthLastDay = new Date(currentYear, currentMonth, 0).getDate();

    for (let index = prevMonthDays; index > 0; index -= 1) {
      const day = prevMonthLastDay - index + 1;
      const date = new Date(currentYear, currentMonth - 1, day);
      dates.push({
        date,
        isToday: isSameDay(date, today),
        isSelected: isSameDay(date, selectedDate),
        isOtherMonth: true,
        isWeekend: isWeekend(date),
        isSelectable: canSelectDate(date),
      });
    }

    for (let day = 1; day <= totalDays; day += 1) {
      const date = new Date(currentYear, currentMonth, day);
      dates.push({
        date,
        isToday: isSameDay(date, today),
        isSelected: isSameDay(date, selectedDate),
        isOtherMonth: false,
        isWeekend: isWeekend(date),
        isSelectable: canSelectDate(date),
      });
    }

    const remainingCells = 42 - dates.length;
    for (let day = 1; day <= remainingCells; day += 1) {
      const date = new Date(currentYear, currentMonth + 1, day);
      dates.push({
        date,
        isToday: isSameDay(date, today),
        isSelected: isSameDay(date, selectedDate),
        isOtherMonth: true,
        isWeekend: isWeekend(date),
        isSelectable: canSelectDate(date),
      });
    }

    return dates;
  }, [canSelectDate, currentMonth, currentYear, selectedDate, today]);

  const noticeId = useId();
  const noticeRef = useRef<HTMLDivElement>(null);
  const [noticeHovered, setNoticeHovered] = useState(false);
  const [noticeFocused, setNoticeFocused] = useState(false);
  const [noticePinned, setNoticePinned] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const noticeOpen = !noticeDismissed && (noticeHovered || noticeFocused || noticePinned);
  const dismissNotice = useCallback(() => {
    setNoticePinned(false);
    setNoticeHovered(false);
    setNoticeDismissed(true);
  }, []);

  useEffect(() => {
    if (!noticeOpen) return;
    const handleOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !noticeRef.current?.contains(event.target)) {
        dismissNotice();
      }
    };
    document.addEventListener('pointerdown', handleOutsidePress);
    return () => document.removeEventListener('pointerdown', handleOutsidePress);
  }, [dismissNotice, noticeOpen]);

  const handleDateSelect = (date: Date, direction: 'forward' | 'backward' = 'forward') => {
    if (!canSelectDate(date)) {
      return;
    }

    const normalized = normalizeSchoolDay(startOfLocalDay(date), direction);
    const nextMonthStart = new Date(normalized.getFullYear(), normalized.getMonth(), 1);
    const currentMonthStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);

    if (nextMonthStart.getTime() !== currentMonthStart.getTime()) {
      setMonthMotionDirection(nextMonthStart > currentMonthStart ? 'next' : 'prev');
      setShouldAnimateMonth(true);
    }

    onDateSelect(normalized);
    setViewDate(nextMonthStart);
  };

  const navigateMonth = (direction: 'prev' | 'next') => {
    setMonthMotionDirection(direction);
    setShouldAnimateMonth(true);
    setViewDate((previous) =>
      direction === 'prev'
        ? new Date(previous.getFullYear(), previous.getMonth() - 1, 1)
        : new Date(previous.getFullYear(), previous.getMonth() + 1, 1)
    );
  };

  const handleDayKeyDown = (event: KeyboardEvent<HTMLButtonElement>, date: Date) => {
    if (!enableAdvancedFeatures) {
      return;
    }

    let offset = 0;
    if (event.key === 'ArrowRight') offset = 1;
    if (event.key === 'ArrowLeft') offset = -1;
    if (event.key === 'ArrowDown') offset = 7;
    if (event.key === 'ArrowUp') offset = -7;

    if (offset !== 0) {
      event.preventDefault();
      handleDateSelect(addDays(date, offset), offset > 0 ? 'forward' : 'backward');
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      handleDateSelect(new Date(currentYear, currentMonth, 1), 'forward');
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      handleDateSelect(new Date(currentYear, currentMonth + 1, 0), 'backward');
    }
  };

  return (
    <div
      className={`calendar-widget rounded-2xl border border-[rgb(var(--color-border)/0.2)] bg-[rgb(var(--color-background)/0.7)] p-3 ${className}`}
    >
      <h2 className="mb-3 text-lg font-medium text-foreground">Datum auswählen</h2>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateMonth('prev')}
            className="h-8 w-8"
            aria-label="Vorheriger Monat"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>

          <span className="font-medium text-foreground">
            {MONTH_NAMES[currentMonth]} {currentYear}
          </span>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigateMonth('next')}
            className="h-8 w-8"
            aria-label="Nächster Monat"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div role="grid" aria-label="Kalender" className="p-2">
          <div className="grid grid-cols-7 gap-0">
            {DAY_NAMES.map((day) => (
              <div
                key={day}
                role="columnheader"
                className="flex items-center justify-center p-2 text-xs font-medium text-muted-foreground"
              >
                {day}
              </div>
            ))}
          </div>

          <div
            key={`${currentYear}-${currentMonth}`}
            className={`grid grid-cols-7 gap-0 ${
              shouldAnimateMonth
                ? monthMotionDirection === 'next'
                  ? 'motion-calendar-next'
                  : 'motion-calendar-prev'
                : ''
            }`}
          >
            {calendarDates.map((calendarDate, index) => {
              const id = toDateId(calendarDate.date);
              return (
                <button
                  key={id}
                  type="button"
                  role="gridcell"
                  style={{ gridColumn: index % 7 + 1, gridRow: Math.floor(index / 7) + 1 }}
                  aria-selected={calendarDate.isSelected}
                  aria-current={calendarDate.isToday ? 'date' : undefined}
                  aria-disabled={!calendarDate.isSelectable}
                  disabled={!calendarDate.isSelectable}
                  onClick={() => handleDateSelect(calendarDate.date)}
                  onKeyDown={(event) => handleDayKeyDown(event, calendarDate.date)}
                  className={[
                    'motion-safe-base m-0.5 flex self-start items-center justify-center rounded-md p-2 text-sm',
                    'focus-visible:ring-ring/60 focus-visible:ring-2 focus-visible:outline-none',
                    calendarDate.isOtherMonth && !calendarDate.isSelectable
                      ? 'text-muted-foreground opacity-60'
                      : 'text-foreground',
                    !calendarDate.isSelectable
                      ? 'cursor-not-allowed bg-muted/30 text-muted-foreground opacity-45'
                      : calendarDate.isSelected
                        ? 'bg-primary text-primary-foreground shadow-[0_0_0_2px_rgb(var(--color-primary)/0.25)]'
                        : 'cursor-pointer hover:bg-accent',
                    calendarDate.isToday && !calendarDate.isSelected ? 'border border-primary motion-fade' : '',
                  ].join(' ')}
                >
                  {calendarDate.date.getDate()}
                </button>
              );
            })}

          </div>
        </div>
      </div>
      {futureLimitNotice ? (
        <div
          ref={noticeRef}
          className="relative ml-auto mt-1 w-fit"
          onPointerEnter={(event) => {
            if (event.pointerType === 'touch') return;
            setNoticeHovered(true);
            setNoticeDismissed(false);
          }}
          onPointerLeave={() => setNoticeHovered(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && noticeOpen) {
              event.preventDefault();
              event.stopPropagation();
              dismissNotice();
            }
          }}
        >
          <button
            type="button"
            aria-label="Information zur Vorschau"
            aria-expanded={noticeOpen}
            aria-describedby={noticeOpen ? noticeId : undefined}
            className="flex h-11 w-11 items-center justify-center rounded-full text-[rgb(var(--color-text-secondary))] transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onFocus={() => {
              setNoticeFocused(true);
              setNoticeDismissed(false);
            }}
            onBlur={() => {
              setNoticeFocused(false);
              setNoticePinned(false);
            }}
            onClick={() => {
              setNoticePinned(!noticePinned);
              setNoticeDismissed(noticePinned);
            }}
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>
          {noticeOpen ? (
            <div
              id={noticeId}
              role="tooltip"
              className="absolute bottom-full right-0 z-50 mb-1 w-64 max-w-[calc(100vw-4rem)] rounded-xl border border-[rgb(var(--color-border)/0.3)] bg-[rgb(var(--color-surface))] p-3 text-xs leading-relaxed text-[rgb(var(--color-text-secondary))] shadow-lg"
            >
              {futureLimitNotice}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
