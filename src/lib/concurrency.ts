/**
 * Runs `worker` for every item with at most `limit` running at once.
 * After a failure no new items start; running ones settle before the error is rethrown.
 */
export async function forEachWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let nextIndex = 0;
  let hasFailed = false;

  const runWorker = async () => {
    while (!hasFailed && nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      try {
        await worker(item);
      } catch (error) {
        hasFailed = true;
        throw error;
      }
    }
  };

  const results = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, runWorker)
  );
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) {
    throw failure.reason;
  }
}
