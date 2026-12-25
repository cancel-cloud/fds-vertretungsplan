// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubstitutions } from './use-substitutions';
import type { SubstitutionSnapshot } from '@/types/dashboard';

vi.mock('@/lib/analytics/posthog-client', () => ({
  captureClientEvent: vi.fn(),
}));
const initial: SubstitutionSnapshot = {
  dateKey: '20261130',
  data: { type: 'substitution', date: 20261130, rows: [], lastUpdate: '10:00' },
  status: 200,
  error: null,
  isStale: true,
  fetchedAt: '2026-11-30T10:01:00Z',
};
afterEach(() => vi.unstubAllGlobals());

describe('server-initialized substitutions', () => {
  it('renders the provided state immediately without a duplicate hydration request', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() =>
      useSubstitutions(new Date(2026, 10, 30), initial)
    );
    expect(result.current.isLoading).toBe(false);
    expect(result.current.resolvedDateKey).toBe('20261130');
    expect(result.current.lastUpdate).toBe('10:00');
    expect(result.current.isStale).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves a server error and permits explicit retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json({ type: 'substitution', date: 20261130, rows: [] })
      );
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() =>
      useSubstitutions(new Date(2026, 10, 30), {
        ...initial,
        data: null,
        error: 'Nicht erreichbar',
        status: 503,
      })
    );
    expect(result.current.error).toBe('Nicht erreichbar');
    await act(async () => result.current.refetch());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects repeated inconsistent responses without navigating or caching the wrong date', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        type: 'substitution',
        date: 20261202,
        schoolDays: [20261201, 20261202],
        rows: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() =>
      useSubstitutions(new Date(2026, 11, 1))
    );
    for (let i = 1; i <= 3; i++) {
      await waitFor(() =>
        expect(result.current.error).toContain('anderen Datum')
      );
      expect(result.current.substitutions).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(i);
      if (i < 3) await act(async () => result.current.refetch());
    }
    log.mockRestore();
  });

  it('fetches a changed date rather than showing the initial date snapshot', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        type: 'substitution',
        date: 20261201,
        rows: [],
        lastUpdate: '11:00',
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result, rerender } = renderHook(
      ({ day }) => useSubstitutions(new Date(2026, 10, day), initial),
      { initialProps: { day: 30 } }
    );
    rerender({ day: 31 });
    await waitFor(() =>
      expect(result.current.resolvedDateKey).toBe('20261201')
    );
    expect(result.current.isStale).toBe(false);
    expect(result.current.lastUpdate).toBe('11:00');
  });
});
