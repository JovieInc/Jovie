/**
 * Per-capture deadline for PR visual review.
 *
 * Most Playwright calls carry their own timeout, but a few do not
 * (`page.title()`, `keyboard.press()`, `tracing.stop()`, `context.close()`).
 * When a page stops answering, one of those can wait forever, and the job sat
 * silent until the CI job timeout cancelled it with no screenshot and no
 * reason. A bounded capture turns that into a logged failure that names the
 * last step it reached, closes the stuck context so the worker moves on, and
 * lets the run write its manifest like any other failure.
 */

export const CAPTURE_DEADLINE_MS = 180_000;
export const CLEANUP_DEADLINE_MS = 15_000;

export class CaptureDeadlineError extends Error {
  constructor(label, ms) {
    super(`${label} did not finish within ${ms}ms`);
    this.name = 'CaptureDeadlineError';
  }
}

/** Resolves or rejects with `work`, or rejects once `ms` passes. */
export async function withDeadline(work, ms, label) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new CaptureDeadlineError(label, ms)), ms);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

const captureSteps = new WeakMap();

/** Records the finer step a prepare helper is on, for the deadline report. */
export function markCaptureStep(page, step) {
  if (page && typeof page === 'object') captureSteps.set(page, step);
}

function lastStep(handle) {
  const pageStep = handle.page ? captureSteps.get(handle.page) : undefined;
  const action = handle.actions?.at(-1);
  if (pageStep && action) return `${action} > ${pageStep}`;
  return pageStep ?? action ?? 'start';
}

/**
 * Wraps one pool capture. The capture gets a `handle` to fill in as it goes
 * (`result`, `actions`, `context`, `page`); on a deadline the handle is what
 * gets reported and cleaned up. Errors other than the deadline pass through.
 */
export function boundCapture(
  capture,
  { deadlineMs = CAPTURE_DEADLINE_MS, log = console.error } = {}
) {
  return async (target, index) => {
    const handle = { result: null, actions: null, context: null, page: null };
    const run = Promise.resolve().then(() => capture(target, index, handle));
    const label = `Capture ${target.route} ${target.viewportName}`;
    try {
      return await withDeadline(run, deadlineMs, label);
    } catch (error) {
      if (!(error instanceof CaptureDeadlineError)) throw error;
      run.catch(() => undefined);
      const message = `${error.message} (last step: ${lastStep(handle)})`;
      log(`Capture failed ${target.route} ${target.viewportName}: ${message}`);
      await withDeadline(
        Promise.resolve().then(() => handle.context?.close()),
        CLEANUP_DEADLINE_MS,
        'Browser context cleanup'
      ).catch(() => undefined);
      if (!handle.result) throw error;
      // A copy, so the abandoned run cannot rewrite the reported outcome.
      return { ...handle.result, status: 'failed', error: message };
    }
  };
}
