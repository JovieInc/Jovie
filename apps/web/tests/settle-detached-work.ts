// Read off globalThis, not imported: a test file may mock schedule-after.
const DETACHED_WORK = Symbol.for('jovie.scheduleAfter.detachedWork');
const LIMIT_MS = 5_000;

function pendingWork(): Set<Promise<unknown>> {
  const holder = globalThis as {
    [DETACHED_WORK]?: Set<Promise<unknown>>;
  };
  return holder[DETACHED_WORK] ?? new Set();
}

/**
 * Waits for work a test file started through `scheduleAfter` and never awaited.
 * In a shared worker it would otherwise finish inside the next file, load that
 * file's mocks, and fail a change that has nothing to do with it (JOV-18210).
 * A rejection is thrown here, so the file that started the work goes red. Work
 * that never ends is left alone after the limit.
 */
export async function settleDetachedWork(limitMs = LIMIT_MS): Promise<void> {
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      expired = true;
      resolve();
    }, limitMs);
  });
  const failures: unknown[] = [];
  // Settling one piece of work can start another.
  while (pendingWork().size > 0 && !expired) {
    const settled = Promise.allSettled([...pendingWork()]).then(results => {
      for (const result of results) {
        if (result.status === 'rejected') failures.push(result.reason);
      }
    });
    await Promise.race([settled, limit]);
  }
  clearTimeout(timer);
  if (failures.length > 0) throw failures[0];
}
