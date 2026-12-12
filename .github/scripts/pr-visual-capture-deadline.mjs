/**
 * Per-capture deadline for PR visual review.
 *
 * Most Playwright calls carry their own timeout, but a few do not
 * (`page.title()`, `keyboard.press()`, `tracing.stop()`, `context.close()`).
 * When a page stops answering, one of those can wait forever, and the job sat
 * silent until the CI job timeout cancelled it with no screenshot and no
 * reason. A bounded capture turns that into a logged failure that names the
 * last step it reached, closes the stuck context so the worker moves on, and
 * lets the run write its manifest like any other failure. Before closing it,
 * the run logs the page's process CPU and, through the DevTools protocol, the
 * JavaScript stack, so a frozen renderer says whether and where it is busy.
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

const STACK_FRAMES = 12;
const SOURCE_FRAMES = 4;
const SOURCE_RADIUS = 160;

/**
 * Pauses the page's main thread and logs where it was running. V8 answers a
 * pause even inside an endless loop; a renderer stuck outside JavaScript never
 * answers, and the caller's deadline reports that instead.
 */
export async function logPausedStack({ context, page }, log) {
  if (!context?.newCDPSession || !page) return;
  const cdp = await context.newCDPSession(page);
  const paused = new Promise(resolve => cdp.once('Debugger.paused', resolve));
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.pause');
  const { callFrames = [] } = await paused;
  log(`Stuck page stack (${callFrames.length} frames):`);
  for (const frame of callFrames.slice(0, STACK_FRAMES)) {
    const { lineNumber, columnNumber } = frame.location;
    const name = frame.functionName || '<anonymous>';
    log(`  at ${name} ${frame.url}:${lineNumber + 1}:${columnNumber + 1}`);
  }
  // Production chunks are minified, so show the code around each frame.
  for (const frame of callFrames.slice(0, SOURCE_FRAMES)) {
    const { scriptId, lineNumber, columnNumber } = frame.location;
    const { scriptSource = '' } = await cdp.send('Debugger.getScriptSource', {
      scriptId,
    });
    const line = scriptSource.split('\n')[lineNumber] ?? '';
    const start = Math.max(0, columnNumber - SOURCE_RADIUS);
    log(
      `  source ${frame.functionName || '<anonymous>'}: ${line.slice(start, columnNumber + SOURCE_RADIUS)}`
    );
  }
}

/**
 * Samples each renderer's and the GPU process's CPU time from the browser
 * side, which answers even when the page does not. A renderer near full CPU is
 * busy in a loop; one near zero is waiting on something.
 */
export async function logProcessCpu({ context }, log, sampleMs = 2_000) {
  const browser = context?.browser?.();
  if (!browser?.newBrowserCDPSession) return;
  const cdp = await browser.newBrowserCDPSession();
  const sample = async () =>
    (await cdp.send('SystemInfo.getProcessInfo')).processInfo ?? [];
  const before = new Map((await sample()).map(p => [p.id, p.cpuTime]));
  await new Promise(resolve => setTimeout(resolve, sampleMs));
  const busy = (await sample())
    .filter(p => p.type === 'renderer' || p.type === 'GPU')
    .map(p => {
      const used = p.cpuTime - (before.get(p.id) ?? p.cpuTime);
      return `${p.type} ${p.id} ${used.toFixed(2)}s`;
    });
  log(`Process CPU over ${sampleMs}ms: ${busy.join(', ') || 'none reported'}`);
}

/** CPU first: it answers from the browser side even if the stack never does. */
export async function diagnoseStuckPage(handle, log) {
  await logProcessCpu(handle, log).catch(error =>
    log(`Process CPU unavailable: ${error.message}`)
  );
  await logPausedStack(handle, log);
}

/**
 * Wraps one pool capture. The capture gets a `handle` to fill in as it goes
 * (`result`, `actions`, `context`, `page`); on a deadline the handle is what
 * gets reported and cleaned up. Errors other than the deadline pass through.
 */
export function boundCapture(
  capture,
  {
    deadlineMs = CAPTURE_DEADLINE_MS,
    log = console.error,
    diagnose = diagnoseStuckPage,
  } = {}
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
        Promise.resolve().then(() => diagnose(handle, log)),
        CLEANUP_DEADLINE_MS,
        'Stuck page diagnosis'
      ).catch(diagnosisError =>
        log(`Stuck page diagnosis unavailable: ${diagnosisError.message}`)
      );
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
