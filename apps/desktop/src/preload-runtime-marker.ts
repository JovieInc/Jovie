interface MarkerRoot {
  readonly dataset: Record<string, string | undefined>;
}

interface MarkerDocument {
  readonly documentElement?: MarkerRoot | null;
  addEventListener?: (
    type: 'DOMContentLoaded',
    listener: () => void,
    options?: { once: boolean }
  ) => void;
}

interface MarkerObserver {
  observe(target: MarkerDocument, options: { childList: true }): void;
  disconnect(): void;
}

export interface ElectronRuntimeMarkerEnv {
  readonly document?: MarkerDocument;
  readonly MutationObserver?: new (callback: () => void) => MarkerObserver;
  readonly platform: string;
}

/**
 * Mark the hosted document as Electron before its first paint.
 *
 * A sandboxed preload usually runs before `<html>` exists. Waiting for
 * DOMContentLoaded is too late for a streamed Next.js document: the app shell
 * skeleton paints with browser chrome, then jumps to the Electron layout when
 * the marker lands (startup flicker). Observe the root's insertion instead and
 * keep DOMContentLoaded only as a fallback.
 */
export function installElectronRuntimeMarker(
  env: ElectronRuntimeMarkerEnv
): void {
  const { document, MutationObserver: Observer, platform } = env;
  let observer: MarkerObserver | undefined;

  const mark = (): boolean => {
    const root = document?.documentElement;
    if (!root) return false;
    root.dataset.desktopRuntime = 'electron';
    root.dataset.electronPlatform = platform;
    observer?.disconnect();
    observer = undefined;
    return true;
  };

  if (mark() || !document) return;

  if (Observer) {
    observer = new Observer(() => {
      mark();
    });
    observer.observe(document, { childList: true });
  }
  document.addEventListener?.(
    'DOMContentLoaded',
    () => {
      mark();
    },
    { once: true }
  );
}
