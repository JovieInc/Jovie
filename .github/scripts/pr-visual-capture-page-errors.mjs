/**
 * Streams a capture page's errors into the job log. CI artifacts can be out of
 * reach, so the log is often the only record: the first uncaught error also
 * prints its stack with the served code around each frame, because production
 * chunks are minified and a bare line:column says nothing.
 */

const PAGE_NOTES = 100;
const STACK_FRAMES = 30;
const PAGE_STACK_LIMIT = 80;
const FOCUS_MOVES = 16;
const FOCUS_CALLS = 3;
const FOCUS_CALL_FRAMES = 10;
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
 * to show a cycle), logs the first focus moves, and logs who calls `focus()`
 * on an element outside the open menu, so a focus fight shows which elements
 * trade focus and which code starts it.
 */
export async function traceFocus(page) {
  if (typeof page.evaluate !== 'function') return;
  const setup = page.evaluate(
    ({ stackLimit, moves, calls, callFrames }) => {
      Error.stackTraceLimit = stackLimit;
      const describe = element => {
        if (!element?.tagName) return String(element);
        const role = element.getAttribute('role') ?? '';
        const slot = element.dataset.slot ?? '';
        const text = (element.textContent ?? '').trim().slice(0, 24);
        const name = `${element.tagName.toLowerCase()}[${role}|${slot}|${text}]`;
        if (text) return name;
        return `${name} ${element.outerHTML.slice(0, 160)}`;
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
      const menu = '[data-slot="common-dropdown-content"]';
      const focus = HTMLElement.prototype.focus;
      let called = 0;
      HTMLElement.prototype.focus = function tracedFocus(options) {
        if (
          called < calls &&
          document.querySelector(menu) &&
          !this.closest(menu)
        ) {
          called += 1;
          console.warn(`focus() call ${called} on ${describe(this)}`);
          const frames = (new Error().stack ?? '').split('\n').slice(2);
          for (const frame of frames.slice(0, callFrames)) {
            console.warn(`focus() call ${called} ${frame.trim()}`);
          }
        }
        return focus.call(this, options);
      };
    },
    {
      stackLimit: PAGE_STACK_LIMIT,
      moves: FOCUS_MOVES,
      calls: FOCUS_CALLS,
      callFrames: FOCUS_CALL_FRAMES,
    }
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
