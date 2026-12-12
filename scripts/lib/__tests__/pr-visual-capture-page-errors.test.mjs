import { describe, expect, it, vi } from 'vitest';
import {
  logStackSource,
  notePageErrors,
  parseStackFrames,
  traceFocus,
} from '../../../.github/scripts/pr-visual-capture-page-errors.mjs';

const CHUNK = 'http://127.0.0.1:3100/_next/static/chunks/menu.js';
const STACK = [
  'RangeError: Maximum call stack size exceeded.',
  `    at flip (${CHUNK}:1:5)`,
  `    at ${CHUNK}:1:18`,
  `    at flip (${CHUNK}:1:5)`,
].join('\n');

describe('PR visual capture page errors', () => {
  it('reads distinct frames from a stack, named or not', () => {
    expect(parseStackFrames(STACK)).toEqual([
      { name: 'flip', url: CHUNK, line: 1, column: 5 },
      { name: '<anonymous>', url: CHUNK, line: 1, column: 18 },
    ]);
  });

  it('logs each frame and the served code around it, fetching a chunk once', async () => {
    const fetchText = vi.fn(async () => 'var flip=()=>o(side);o=()=>flip();');
    const log = vi.fn();
    await logStackSource(STACK, log, fetchText);
    expect(fetchText).toHaveBeenCalledTimes(1);
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      `  at flip ${CHUNK}:1:5`,
      `  at <anonymous> ${CHUNK}:1:18`,
      '  source flip: var flip=()=>o(side);o=()=>flip();',
      '  source <anonymous>: var flip=()=>o(side);o=()=>flip();',
    ]);
  });

  it('caps the notes and logs the first stack only once', async () => {
    const handlers = {};
    const page = { on: (event, handler) => (handlers[event] = handler) };
    const log = vi.fn();
    notePageErrors(page, 'share capture', log);
    for (let index = 0; index < 105; index++) {
      handlers.pageerror({ message: 'Maximum call stack size exceeded.' });
    }
    handlers.crash();
    const notes = log.mock.calls.filter(([line]) =>
      line.startsWith('[share capture] pageerror')
    );
    expect(notes).toHaveLength(100);
    expect(log).not.toHaveBeenCalledWith('[share capture] renderer crashed');
  });

  it('sets up focus tracing in the page with a longer stack limit', async () => {
    const evaluate = vi.fn(async () => {});
    await traceFocus({ evaluate });
    expect(evaluate).toHaveBeenCalledWith(expect.any(Function), {
      stackLimit: 80,
      moves: 16,
      calls: 3,
      callFrames: 10,
    });
  });

  it('does not wait forever when the page never answers the setup', async () => {
    vi.useFakeTimers();
    try {
      const traced = traceFocus({ evaluate: () => new Promise(() => {}) });
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(traced).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
