import { describe, expect, it } from 'vitest';
import { forEachWithConcurrency } from '@/lib/concurrency';

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe('forEachWithConcurrency', () => {
  it('processes every item without exceeding the limit', async () => {
    const seen: number[] = [];
    let running = 0;
    let peak = 0;

    await forEachWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      running += 1;
      peak = Math.max(peak, running);
      await tick();
      seen.push(item);
      running -= 1;
    });

    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });

  it('stops starting items after a failure and lets running ones finish', async () => {
    const started: number[] = [];
    const finished: number[] = [];

    await expect(
      forEachWithConcurrency([1, 2, 3, 4], 2, async (item) => {
        started.push(item);
        if (item === 1) throw new Error('boom');
        await tick();
        finished.push(item);
      })
    ).rejects.toThrow('boom');

    expect(started).toEqual([1, 2]);
    expect(finished).toEqual([2]);
  });

  it('handles an empty list', async () => {
    await expect(forEachWithConcurrency([], 5, async () => {})).resolves.toBeUndefined();
  });
});
