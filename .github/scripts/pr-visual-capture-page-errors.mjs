/**
 * Streams a capture page's errors into the job log. CI artifacts can be out of
 * reach, so the log is often the only record: the first uncaught error also
 * prints its stack with the served code around each frame, because production
 * chunks are minified and a bare line:column says nothing.
 */

const PAGE_NOTES = 60;
const STACK_FRAMES = 30;
const PAGE_STACK_LIMIT = 80;
const FOCUS_MOVES = 40;
const TRACE_SETUP_MS = 5_000;
const SOURCE_FRAMES = 6;
const SOURCE_RADIUS = 120;
const FETCH_TIMEOUT_MS = 5_000;
const FRAME = /at (?:(.+?) \()?(https?:\/\/[^\s)]+):(\d+):(\d+)\)?/;

/** Distinct `{ name, url, line, column }` frames from an error stack. */
export function parseStackFrames(stack, limit = STACK_FRAMES) {
  const seen = new Set();
  const frames = [];
  for (const text of String(stack ?? '').split('\n')) {
    const match = FRAME.exec(text);
    if (!match) continue;
    const [, name = '<anonymous>', url, line, column] = match;
    const key = `${url}:${line}:${column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    frames.push({ name, url, line: Number(line), column: Number(column) });
    if (frames.length >= limit) break;
  }
  return frames;
}

/** Logs each frame, then the served code around the first few. */
export async function logStackSource(stack, log, fetchText = defaultFetch) {
  const frames = parseStackFrames(stack);
  const sources = new Map();
  for (const frame of frames) {
    log(`  at ${frame.name} ${frame.url}:${frame.line}:${frame.column}`);
  }
  for (const frame of frames.slice(0, SOURCE_FRAMES)) {
    if (!sources.has(frame.url)) {
      sources.set(
        frame.url,
        fetchText(frame.url).catch(() => '')
      );
    }
    const line = (await sources.get(frame.url)).split('\n')[frame.line - 1];
    if (!line) continue;
    const start = Math.max(0, frame.column - 1 - SOURCE_RADIUS);
    const code = line.slice(start, frame.column - 1 + SOURCE_RADIUS);
    log(`  source ${frame.name}: ${code}`);
  }
}

async function defaultFetch(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  return response.ok ? response.text() : '';
}

/**
 * Lengthens the page's error stacks (V8 keeps 10 frames by default, too few
 * to show a cycle) and logs the first focus moves, so a focus fight between
 * two components shows which elements trade focus.
 */
export async function traceFocus(page) {
  if (typeof page.evaluate !== 'function') return;
  const setup = page.evaluate(
    ({ stackLimit, moves }) => {
      Error.stackTraceLimit = stackLimit;
      const describe = element => {
        if (!element?.tagName) return String(element);
        const role = element.getAttribute('role') ?? '';
        const slot = element.dataset.slot ?? '';
        const text = (element.textContent ?? '').trim().slice(0, 24);
        return `${element.tagName.toLowerCase()}[${role}|${slot}|${text}]`;
      };
      let logged = 0;
      for (const type of ['focusin', 'focusout']) {
        document.addEventListener(
          type,
          /** @param {FocusEvent} event */
          event => {
            if (logged++ >= moves) return;
            const from = describe(event.target);
            console.warn(
              `focus ${type} ${from} -> ${describe(event.relatedTarget)}`
            );
          },
          true
        );
      }
    },
    { stackLimit: PAGE_STACK_LIMIT, moves: FOCUS_MOVES }
  );
  let timer;
  const expired = new Promise(resolve => {
    timer = setTimeout(resolve, TRACE_SETUP_MS);
  });
  await Promise.race([setup.catch(() => undefined), expired]);
  clearTimeout(timer);
}

/** Notes console errors, uncaught errors and crashes, up to a cap. */
export function notePageErrors(page, label, log = console.error) {
  if (typeof page.on !== 'function') return;
  let noted = 0;
  let stackLogged = false;
  const note = text => {
    if (noted++ < PAGE_NOTES) log(`[${label}] ${text}`);
  };
  page.on('console', message => {
    const type = message.type();
    if (type === 'error' || type === 'warning') {
      note(`${type}: ${message.text().slice(0, 300)}`);
    }
  });
  page.on('pageerror', error => {
    note(`pageerror: ${error.message}`);
    if (stackLogged || !error.stack) return;
    stackLogged = true;
    log(`[${label}] first pageerror stack:`);
    logStackSource(error.stack, line => log(`[${label}] ${line}`)).catch(
      stackError => log(`[${label}] stack source unavailable: ${stackError}`)
    );
  });
  page.on('crash', () => note('renderer crashed'));
}
