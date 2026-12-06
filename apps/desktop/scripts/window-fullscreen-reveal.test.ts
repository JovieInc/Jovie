import { describe, expect, it, vi } from 'vitest';
import { revealLaunchWindow } from '../src/window-fullscreen-reveal';

function fakeWindow() {
  const listeners = new Set<() => void>();
  const events: string[] = [];
  const state = { visible: false, fullscreen: false, destroyed: false };
  const win = {
    isDestroyed: () => state.destroyed,
    isVisible: () => state.visible,
    isFullScreen: () => state.fullscreen,
    setFullScreen: vi.fn((flag: boolean) => events.push(`fullscreen:${flag}`)),
    once: (_event: 'enter-full-screen', listener: () => void) =>
      listeners.add(listener),
    removeListener: (_event: 'enter-full-screen', listener: () => void) =>
      listeners.delete(listener),
  };
  const show = vi.fn(() => {
    state.visible = true;
    events.push(state.fullscreen ? 'show:fullscreen' : 'show:windowed');
  });
  const enterFullScreen = () => {
    state.fullscreen = true;
    for (const listener of [...listeners]) listener();
  };
  return { win, show, events, state, enterFullScreen };
}

function manualTimer() {
  let pending: (() => void) | undefined;
  return {
    setTimer: (callback: () => void) => {
      pending = callback;
      return 1;
    },
    clearTimer: () => {
      pending = undefined;
    },
    fire: () => pending?.(),
    isPending: () => pending !== undefined,
  };
}

describe('revealLaunchWindow', () => {
  it('shows a windowed launch straight away', () => {
    const { win, show, events } = fakeWindow();
    revealLaunchWindow({ win, restoreFullscreen: false, show });
    expect(events).toEqual(['show:windowed']);
  });

  it('enters fullscreen before the first visible frame', () => {
    const { win, show, events, enterFullScreen } = fakeWindow();
    const timer = manualTimer();
    revealLaunchWindow({ win, restoreFullscreen: true, show, ...timer });

    expect(events).toEqual(['fullscreen:true']);
    expect(show).not.toHaveBeenCalled();

    enterFullScreen();
    // No windowed frame and no second fullscreen request.
    expect(events).toEqual(['fullscreen:true', 'show:fullscreen']);
    expect(timer.isPending()).toBe(false);
  });

  it('still reveals and goes fullscreen when the transition never reports', () => {
    const { win, show, events, enterFullScreen } = fakeWindow();
    const timer = manualTimer();
    revealLaunchWindow({ win, restoreFullscreen: true, show, ...timer });

    timer.fire();
    expect(events).toEqual([
      'fullscreen:true',
      'show:windowed',
      'fullscreen:true',
    ]);

    // A late transition does not show the window a second time.
    enterFullScreen();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a destroyed window', () => {
    const { win, show, state } = fakeWindow();
    state.destroyed = true;
    revealLaunchWindow({ win, restoreFullscreen: true, show });
    expect(show).not.toHaveBeenCalled();
    expect(win.setFullScreen).not.toHaveBeenCalled();
  });
});
