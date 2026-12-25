/**
 * Runs `worker` for every item with at most `limit` running at once.
 * Finish independent items before reporting the first error to the caller.
 */
export async function forEachWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let nextIndex = 0;
  let failure: { reason: unknown } | undefined;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      try {
        await worker(item);
      } catch (error) {
        failure ??= { reason: error };
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, runWorker)
  );
  if (failure) {
    throw failure.reason;
  }
}
