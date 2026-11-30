import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarWidget } from '@/components/calendar-widget';

describe('CalendarWidget adjacent months', () => {
  const notice = 'Auf Wunsch der Lehrkräfte ist die Vorschau auf die nächsten zwei Schultage begrenzt.';
  const setupNotice = () => render(
    <CalendarWidget
      selectedDate={new Date(2026, 10, 30)}
      minDate={new Date(2026, 10, 26)}
      maxDate={new Date(2026, 11, 2)}
      futureLimitNotice={notice}
      onDateSelect={vi.fn()}
    />
  );

  it('keeps the explanation collapsed behind a compact info button', () => {
    setupNotice();
    expect(screen.getByRole('button', { name: 'Information zur Vorschau' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.getAllByRole('gridcell')).toHaveLength(42);
    expect(screen.getAllByRole('gridcell', { name: '1' }).at(-1)).toBeEnabled();
  });

  it('shows the explanation on hover and hides it on leave', () => {
    setupNotice();
    const trigger = screen.getByRole('button', { name: 'Information zur Vorschau' });
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    expect(screen.getByRole('tooltip')).toHaveTextContent(notice);
    fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens on a tap and closes on the second tap or outside press', () => {
    setupNotice();
    const trigger = screen.getByRole('button', { name: 'Information zur Vorschau' });
    fireEvent.click(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent(notice);
    fireEvent.click(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('supports keyboard focus and Escape dismissal', () => {
    setupNotice();
    const trigger = screen.getByRole('button', { name: 'Information zur Vorschau' });
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent(notice);
    expect(trigger).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    fireEvent.blur(trigger);
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('does not show a trigger when there is no future-limit explanation', () => {
    render(<CalendarWidget selectedDate={new Date(2026, 10, 30)} onDateSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Information zur Vorschau' })).not.toBeInTheDocument();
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
