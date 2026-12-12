import { describe, expect, it, vi } from 'vitest';
import {
  boundCapture,
  CaptureDeadlineError,
  logPausedStack,
  logProcessCpu,
  markCaptureStep,
  withDeadline,
} from '../../../.github/scripts/pr-visual-capture-deadline.mjs';

const TARGET = {
  route: '/renders/surfaces/library-work',
  viewportName: 'mobile',
};
const never = () => new Promise(() => {});

describe('PR visual capture deadline', () => {
  it('returns the work when it finishes first', async () => {
    await expect(
      withDeadline(Promise.resolve('done'), 50, 'Work')
    ).resolves.toBe('done');
  });

  it('rejects with a deadline error when the work never settles', async () => {
    await expect(withDeadline(never(), 10, 'Work')).rejects.toBeInstanceOf(
      CaptureDeadlineError
    );
  });

  it('turns a stuck capture into a failed result that names its last step', async () => {
    const log = vi.fn();
    const close = vi.fn(async () => {});
    const page = {};
    const capture = boundCapture(
      async (_target, _index, handle) => {
        const actions = ['navigate:/renders/surfaces/library-work'];
        Object.assign(handle, {
          result: { route: TARGET.route, status: 'blocked', actions },
          actions,
          context: { close },
          page,
        });
        markCaptureStep(page, 'share:hover:Instagram');
        return never();
      },
      { deadlineMs: 10, log }
    );
    const result = await capture(TARGET, 0);
    expect(result.status).toBe('failed');
    expect(result.error).toContain('did not finish within 10ms');
    expect(result.error).toContain(
      'last step: navigate:/renders/surfaces/library-work > share:hover:Instagram'
    );
    expect(close).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(`Capture failed ${TARGET.route} mobile:`)
    );
  });

  it('keeps the reported outcome when the abandoned capture settles later', async () => {
    /** @type {() => void} */
    let release = () => {};
    const capture = boundCapture(
      async (_target, _index, handle) => {
        handle.result = { status: 'blocked' };
        await new Promise(resolve => {
          release = () => resolve(undefined);
        });
        handle.result.status = 'captured';
        return handle.result;
      },
      { deadlineMs: 10, log: () => {} }
    );
    const result = await capture(TARGET, 0);
    release();
    await Promise.resolve();
    expect(result.status).toBe('failed');
  });

  it('still reports when closing the stuck context hangs too', async () => {
    const capture = boundCapture(
      async (_target, _index, handle) => {
        handle.result = { status: 'blocked' };
        handle.context = { close: never };
        return never();
      },
      { deadlineMs: 10, log: () => {} }
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = capture(TARGET, 0);
      await vi.advanceTimersByTimeAsync(20_000);
      await expect(pending).resolves.toMatchObject({ status: 'failed' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes ordinary results and errors through unchanged', async () => {
    const ok = boundCapture(async () => ({ status: 'captured' }));
    await expect(ok(TARGET, 0)).resolves.toEqual({ status: 'captured' });
    const broken = boundCapture(async () => {
      throw new Error('No routes supplied');
    });
    await expect(broken(TARGET, 0)).rejects.toThrow('No routes supplied');
  });

  it('rethrows the deadline when the capture stalled before building a result', async () => {
    const capture = boundCapture(never, { deadlineMs: 10, log: () => {} });
    await expect(capture(TARGET, 0)).rejects.toBeInstanceOf(
      CaptureDeadlineError
    );
  });

  it('logs where a frozen page was running, with the minified code around it', async () => {
    const listeners = {};
    const cdp = {
      once: vi.fn((event, listener) => {
        listeners[event] = listener;
      }),
      send: vi.fn(async method => {
        if (method === 'Debugger.pause') {
          listeners['Debugger.paused']({
            callFrames: [
              {
                functionName: 'flip',
                url: 'http://127.0.0.1:3100/_next/static/chunks/menu.js',
                location: { scriptId: '7', lineNumber: 0, columnNumber: 4 },
              },
            ],
          });
        }
        if (method === 'Debugger.getScriptSource') {
          return { scriptSource: 'var flip=()=>side="left";' };
        }
        return {};
      }),
    };
    const log = vi.fn();
    await logPausedStack(
      { context: { newCDPSession: async () => cdp }, page: {} },
      log
    );
    expect(cdp.send).toHaveBeenCalledWith('Debugger.enable');
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      'Stuck page stack (1 frames):',
      '  at flip http://127.0.0.1:3100/_next/static/chunks/menu.js:1:5',
      '  source flip: var flip=()=>side="left";',
    ]);
  });

  it('still reports and cleans up when the diagnosis fails', async () => {
    const log = vi.fn();
    const close = vi.fn(async () => {});
    const capture = boundCapture(
      async (_target, _index, handle) => {
        Object.assign(handle, {
          result: { route: TARGET.route, status: 'blocked' },
          context: { close },
          page: {},
        });
        return never();
      },
      {
        deadlineMs: 10,
        log,
        diagnose: async () => {
          throw new Error('renderer not answering');
        },
      }
    );
    await expect(capture(TARGET, 0)).resolves.toMatchObject({
      status: 'failed',
    });
    expect(log).toHaveBeenCalledWith(
      'Stuck page diagnosis unavailable: renderer not answering'
    );
    expect(close).toHaveBeenCalled();
  });

  it('logs renderer and GPU CPU from the browser side', async () => {
    const samples = [
      [
        { id: 1, type: 'browser', cpuTime: 1 },
        { id: 2, type: 'renderer', cpuTime: 10 },
        { id: 3, type: 'GPU', cpuTime: 4 },
      ],
      [
        { id: 1, type: 'browser', cpuTime: 1.5 },
        { id: 2, type: 'renderer', cpuTime: 11.95 },
        { id: 3, type: 'GPU', cpuTime: 4.01 },
      ],
    ];
    const cdp = { send: vi.fn(async () => ({ processInfo: samples.shift() })) };
    const browser = { newBrowserCDPSession: async () => cdp };
    const log = vi.fn();
    await logProcessCpu({ context: { browser: () => browser } }, log, 1);
    expect(log).toHaveBeenCalledWith(
      'Process CPU over 1ms: renderer 2 1.95s, GPU 3 0.01s'
    );
  });
});
