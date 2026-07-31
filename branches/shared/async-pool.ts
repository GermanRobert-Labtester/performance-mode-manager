// Bounded-concurrency map for I/O that is independent per item.
//
// Several collectors run one subprocess per unit, device, or PID — up to 80 of
// them — and did so strictly sequentially, which is where the wall time went.
// `Promise.all` over the same list fixes the latency and replaces it with a
// worse problem: 80 simultaneous `systemctl show` processes is a load spike on
// the machine this app exists to keep responsive. This runs a fixed number at a
// time instead.

/** Enough parallelism to hide process-spawn latency without a thundering herd. */
export const DEFAULT_IO_CONCURRENCY = 8;

/**
 * Map `fn` over `items` with at most `limit` calls in flight.
 *
 * Results come back in **input order** regardless of completion order, because
 * callers render them as ordered tables. A rejection propagates: callers that
 * want per-item tolerance catch inside `fn`, which is what the existing
 * `cmd()`-based collectors already do by returning `null` on failure.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  if (items.length === 0) return results;

  // A limit of 0 or less would start no workers and never settle, turning a
  // slow snapshot into a hung one. Degrade to sequential instead.
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));

  let next = 0;
  const runWorker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: workers }, runWorker));
  return results;
}
