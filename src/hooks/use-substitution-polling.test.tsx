import { webcrypto } from 'node:crypto';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubstitutionPolling } from './use-substitution-polling';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function start(today: string, respond: (date: number) => number | null, stale = false) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(today));
  const delivered = vi.fn();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'Notification',
    class {
      constructor(title: string, options: NotificationOptions) {
        delivered(title, options, this);
      }
    }
  );
  const requests: number[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const date = Number(url.split('date=')[1]);
      requests.push(date);
      const returned = respond(date);
      if (!returned) return Response.json({ error: 'Unavailable' }, { status: 503 });
      return Response.json(
        {
          type: 'substitution',
          date: returned,
          rows: [
            {
              data: ['1', '07:45-08:30', '10A', 'MAT', 'A101', 'ABC', 'Vertretung', ''],
              cssClasses: [],
              cellClasses: {},
              group: '10A',
            },
          ],
        },
        { headers: stale ? { 'X-Data-Source': 'stale-cache' } : {} }
      );
    })
  );
  renderHook(() =>
    useSubstitutionPolling({
      userId: 'test',
      enabled: true,
      lookahead: 2,
      entries: [
        {
          weekday: 'WED',
          startPeriod: 1,
          duration: 1,
          subjectCode: 'MAT',
          teacherCode: 'ABC',
          room: null,
          weekMode: 'ALL',
        },
      ],
    })
  );
  return { delivered, requests };
}

describe('foreground school days', () => {
  it.each(['2026-12-25', '2027-01-12'])('stops at a holiday on %s', async (today) => {
    const { requests, delivered } = start(today + 'T12:00Z', () => 20270113);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requests).toEqual([Number(today.replaceAll('-', ''))]);
    expect(delivered).not.toHaveBeenCalled();
  });
  it('does not cross the break from the last school day', async () => {
    const { requests, delivered } = start('2026-12-22T12:00Z', (date) => (date === 20261222 ? date : 20270113));
    await waitFor(() => expect(requests).toEqual([20261222, 20261223]));
    expect(delivered).not.toHaveBeenCalled();
  });
  it('uses the Berlin day, returned weekday and date tag once across repeated polls', async () => {
    const { requests, delivered } = start('2027-01-12T23:01Z', (date) => date);
    await waitFor(() => expect(requests).toEqual([20270113, 20270114, 20270115]));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(requests).toHaveLength(6));
    expect(delivered).toHaveBeenCalledTimes(1);
    expect(delivered).toHaveBeenCalledWith(
      expect.stringContaining('13.01.'),
      expect.objectContaining({ tag: expect.stringContaining('fds-sub-20270113-') }),
      expect.anything()
    );
    vi.spyOn(window, 'focus').mockImplementation(() => {});
    delivered.mock.calls[0][2].onclick();
    expect(router.push).toHaveBeenCalledWith('/stundenplan/dashboard?date=20270113');
  });
  it('counts Monday after Friday', async () => {
    const { requests } = start('2026-12-04T10:00Z', (date) => date);
    await waitFor(() => expect(requests).toEqual([20261204, 20261207, 20261208]));
  });
  it.each([true, false])('skips unavailable data including stale responses (%s)', async (stale) => {
    const { requests, delivered } = start('2027-01-13T10:00Z', (date) => (stale ? date : null), stale);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requests).toEqual([20270113]);
    expect(delivered).not.toHaveBeenCalled();
  });
});
