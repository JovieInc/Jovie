import { describe, expect, it, vi } from 'vitest';
import { installElectronRuntimeMarker } from '../src/preload-runtime-marker';

type Root = { dataset: Record<string, string | undefined> };

function fakeDocument(root: Root | null) {
  const listeners: Array<() => void> = [];
  const doc = {
    documentElement: root,
    addEventListener: vi.fn((_type: string, listener: () => void) => {
      listeners.push(listener);
    }),
  };
  return { doc, fireDomContentLoaded: () => listeners.forEach(l => l()) };
}

function fakeObserver() {
  const instances: Array<{ callback: () => void; disconnect: () => void }> = [];
  class Observer {
    readonly disconnect = vi.fn();
    constructor(readonly callback: () => void) {
      instances.push(this);
    }
    observe = vi.fn();
  }
  return { Observer, instances };
}

describe('installElectronRuntimeMarker', () => {
  it('marks an existing root immediately', () => {
    const root: Root = { dataset: {} };
    const { doc } = fakeDocument(root);
    installElectronRuntimeMarker({ document: doc, platform: 'darwin' });
    expect(root.dataset.desktopRuntime).toBe('electron');
    expect(root.dataset.electronPlatform).toBe('darwin');
    expect(doc.addEventListener).not.toHaveBeenCalled();
  });

  it('marks <html> as soon as it is inserted, before DOMContentLoaded', () => {
    const { doc } = fakeDocument(null);
    const { Observer, instances } = fakeObserver();
    installElectronRuntimeMarker({
      document: doc,
      MutationObserver: Observer,
      platform: 'darwin',
    });
    expect(instances).toHaveLength(1);

    // The streamed document inserts <html>; first paint can follow at once.
    const root: Root = { dataset: {} };
    doc.documentElement = root;
    instances[0].callback();

    expect(root.dataset.desktopRuntime).toBe('electron');
    expect(instances[0].disconnect).toHaveBeenCalled();
  });

  it('falls back to DOMContentLoaded without MutationObserver', () => {
    const { doc, fireDomContentLoaded } = fakeDocument(null);
    installElectronRuntimeMarker({ document: doc, platform: 'darwin' });
    const root: Root = { dataset: {} };
    doc.documentElement = root;
    fireDomContentLoaded();
    expect(root.dataset.desktopRuntime).toBe('electron');
  });

  it('is a no-op without a document', () => {
    expect(() =>
      installElectronRuntimeMarker({ platform: 'darwin' })
    ).not.toThrow();
  });
});
