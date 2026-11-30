import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarWidget } from '@/components/calendar-widget';

describe('CalendarWidget adjacent months', () => {
  it('shows the future-limit explanation over future dates without blocking allowed dates', () => {
    const onDateSelect = vi.fn();
    render(
      <CalendarWidget
        selectedDate={new Date(2026, 10, 30)}
        minDate={new Date(2026, 10, 26)}
        maxDate={new Date(2026, 11, 2)}
        futureLimitNotice="Auf Wunsch der Lehrkräfte ist die Vorschau auf die nächsten zwei Schultage begrenzt."
        onDateSelect={onDateSelect}
      />
    );
    expect(screen.getByRole('note')).toHaveTextContent('Auf Wunsch der Lehrkräfte');
    const decemberFirst = screen.getAllByRole('gridcell', { name: '1' }).at(-1)!;
    fireEvent.click(decemberFirst);
    expect(onDateSelect).toHaveBeenCalledWith(new Date(2026, 11, 1));
  });

  it('omits the note when the displayed dates are all before the future cutoff', () => {
    render(
      <CalendarWidget
        selectedDate={new Date(2026, 9, 15)}
        maxDate={new Date(2026, 11, 2)}
        futureLimitNotice="Vorschau begrenzt"
        onDateSelect={vi.fn()}
      />
    );
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('selects December 1 directly from the November grid', () => {
    const onDateSelect = vi.fn();
    render(
      <CalendarWidget
        selectedDate={new Date(2026, 10, 30)}
        minDate={new Date(2026, 10, 26)}
        maxDate={new Date(2026, 11, 2)}
        onDateSelect={onDateSelect}
      />
    );
    const decemberFirst = screen.getAllByRole('gridcell', { name: '1' }).at(-1)!;
    expect(decemberFirst).toBeEnabled();
    fireEvent.click(decemberFirst);
    expect(onDateSelect).toHaveBeenCalledWith(new Date(2026, 11, 1));
    expect(screen.getByText('Dezember 2026')).toBeInTheDocument();
  });

  it('selects November 30 directly from the December grid', () => {
    const onDateSelect = vi.fn();
    render(
      <CalendarWidget
        selectedDate={new Date(2026, 11, 1)}
        minDate={new Date(2026, 10, 27)}
        maxDate={new Date(2026, 11, 3)}
        onDateSelect={onDateSelect}
      />
    );
    const novemberLast = screen.getAllByRole('gridcell', { name: '30' })[0];
    expect(novemberLast).toBeEnabled();
    fireEvent.click(novemberLast);
    expect(onDateSelect).toHaveBeenCalledWith(new Date(2026, 10, 30));
    expect(screen.getByText('November 2026')).toBeInTheDocument();
  });

  it('gives selectable adjacent dates the same contrast as current-month dates', () => {
    render(
      <CalendarWidget
        selectedDate={new Date(2026, 10, 30)}
        minDate={new Date(2026, 10, 26)}
        maxDate={new Date(2026, 11, 2)}
        onDateSelect={vi.fn()}
      />
    );
    const decemberFirst = screen.getAllByRole('gridcell', { name: '1' }).at(-1)!;
    expect(decemberFirst).toHaveClass('text-foreground');
    expect(decemberFirst).not.toHaveClass('opacity-60');
    const decemberThird = screen.getAllByRole('gridcell', { name: '3' }).at(-1)!;
    expect(decemberThird).toBeDisabled();
  });
});
