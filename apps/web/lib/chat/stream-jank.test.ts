import { afterEach, expect, it, vi } from 'vitest';
import { observeStream, startChatLatency } from './stream-jank';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('times visible text on Send clock, drains shifts and stops after the final paint', () => {
  let tick: FrameRequestCallback = () => {};
  let collect: (list: unknown) => void = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      static supportedEntryTypes = ['layout-shift'];
      constructor(cb: typeof collect) {
        collect = cb;
      }
      observe() {}
      takeRecords() {
        return [{ value: 0.02 }];
      }
      disconnect = disconnect;
    }
  );
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    tick = fn;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const clock = vi.spyOn(performance, 'now').mockReturnValue(55);
  const emit = vi.fn();
  const stream = observeStream(5, emit);
  document.body.innerHTML =
    '<div data-testid="chat-message-scroll"><div data-role="assistant" data-message-id="1"><div data-testid="chat-message-reply"></div></div></div>';
  const reply = document.querySelector<HTMLElement>(
    '[data-testid="chat-message-reply"]'
  );
  if (!reply) throw new Error('fixture missing');
  Object.defineProperty(reply, 'innerText', { value: 'test' });
  clock.mockReturnValue(70);
  tick(70);
  collect({ getEntries: () => [{ value: 0.01 }] });
  Object.defineProperty(reply, 'getClientRects', { value: () => [{}] });
  clock.mockReturnValue(130);
  tick(130);
  stream?.finish();
  clock.mockReturnValue(145);
  tick(145);
  expect(emit).not.toHaveBeenCalled();
  clock.mockReturnValue(160);
  tick(160);
  expect(emit).toHaveBeenCalledExactlyOnceWith({
    first_word_ms: 125,
    finished_ms: 155,
    layout_shift: 0.03,
    longest_frame_ms: 60,
  });
  expect(disconnect).toHaveBeenCalledOnce();
});

it('drops interrupted turns without a sample', () => {
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', () => 42);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const emit = vi.fn();
  observeStream(0, emit)?.cancel();
  expect(cancel).toHaveBeenCalledWith(42);
  expect(emit).not.toHaveBeenCalled();
});

it.each([
  ['JovieDesktop/1', 'mac'],
  ['Browser', 'web'],
])(
  'keeps the SDK timers and sends one anonymous sample on %s',
  (agent, surface) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
    const beacon = vi.fn();
    vi.stubGlobal('fetch', beacon);
    let tick: FrameRequestCallback = () => {};
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      tick = fn;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const turn = startChatLatency('private');
    turn.headers(new Set());
    turn.headers(new Set());
    turn.firstToken();
    turn.firstToken();
    turn.finish();
    tick(1);
    tick(2);
    return Promise.resolve().then(() => {
      expect(beacon).toHaveBeenCalledOnce();
      expect(JSON.parse(beacon.mock.calls[0]?.[1].body)).toEqual({
        chat_surface: surface,
        first_word_ms: null,
        finished_ms: expect.any(Number),
        layout_shift: null,
        longest_frame_ms: expect.any(Number),
      });
    });
  }
);
