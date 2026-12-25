import { afterEach, expect, it, vi } from 'vitest';
import { buildUntisRequestPayload, requestUntisSubstitutionData } from '@/lib/untis-client';

const request = (date = 20260216) =>
  requestUntisSubstitutionData('https://mock.invalid', buildUntisRequestPayload(date, 'test'));
const success = () => Response.json({ payload: { rows: [{ data: ['1'] }] } });

afterEach(() => vi.unstubAllGlobals());

it('shares only pending calls for the same day and isolates nested results', async () => {
  const fetchMock = vi.fn(success);
  vi.stubGlobal('fetch', fetchMock);
  const [first, second] = await Promise.all([request(), request(), request(20260217)]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  first.payload!.rows[0].data[0] = 'changed';
  expect(second.payload!.rows[0].data[0]).toBe('1');
  await request();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it.each(['AbortError', 'Error'])('clears a shared %s before the next request', async (name) => {
  const fetchMock = vi.fn(success).mockRejectedValueOnce(new DOMException('failed', name));
  vi.stubGlobal('fetch', fetchMock);
  const results = await Promise.allSettled([request(), request()]);
  expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
  await expect(request()).resolves.toHaveProperty('payload.rows');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
