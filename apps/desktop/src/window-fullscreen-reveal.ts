/**
 * Reveal a launch window, entering native fullscreen first when the user left
 * it that way.
 *
 * Showing the window and then calling setFullScreen paints one windowed frame
 * and plays the zoom from windowed to fullscreen on every launch (startup
 * flicker). Enter fullscreen while the window is still hidden and show it once
 * the transition lands, so the first visible frame is already fullscreen. A
 * fallback still reveals the window if the transition never reports back.
 */
export interface FullscreenRevealWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isFullScreen(): boolean;
  setFullScreen(flag: boolean): void;
  once(event: 'enter-full-screen', listener: () => void): unknown;
  removeListener(event: 'enter-full-screen', listener: () => void): unknown;
}

export const FULLSCREEN_REVEAL_FALLBACK_MS = 1000;

export function revealLaunchWindow(input: {
  readonly win: FullscreenRevealWindow;
  readonly restoreFullscreen: boolean;
  readonly show: () => void;
  readonly fallbackMs?: number;
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (timer: unknown) => void;
}): void {
  const { win, show } = input;
  if (win.isDestroyed()) return;
  if (!input.restoreFullscreen || win.isFullScreen()) {
    show();
    return;
  }

  const setTimer =
    input.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer =
    input.clearTimer ??
    (timer => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let revealed = false;
  let timer: unknown;

  const reveal = (): void => {
    if (revealed) return;
    revealed = true;
    clearTimer(timer);
    win.removeListener('enter-full-screen', reveal);
    if (win.isDestroyed()) return;
    show();
    // The transition did not land: keep the old behavior, fullscreen after
    // show, rather than leave a launch windowed.
    if (!win.isFullScreen()) win.setFullScreen(true);
  };

  win.once('enter-full-screen', reveal);
  timer = setTimer(reveal, input.fallbackMs ?? FULLSCREEN_REVEAL_FALLBACK_MS);
  win.setFullScreen(true);
}
