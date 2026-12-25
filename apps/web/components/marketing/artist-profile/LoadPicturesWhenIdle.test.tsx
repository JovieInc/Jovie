import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadPicturesWhenIdle } from './LoadPicturesWhenIdle';

function renderPage() {
  const { container } = render(
    <>
      <img alt='Footer' data-testid='outside' loading='lazy' />
      <main>
        <img alt='Shown' data-testid='shown' loading='lazy' />
        <img alt='Hidden' data-testid='hidden' loading='lazy' />
      </main>
      <LoadPicturesWhenIdle />
    </>
  );
  const loading = (id: string) =>
    container.querySelector(`[data-testid="${id}"]`)?.getAttribute('loading');
  return { loading };
}

describe('LoadPicturesWhenIdle', () => {
  let runIdle: (() => void) | undefined;

  beforeEach(() => {
    runIdle = undefined;
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      runIdle = callback;
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (
      this: Element
    ) {
      const boxes = this.getAttribute('data-testid') === 'hidden' ? 0 : 1;
      return { length: boxes } as DOMRectList;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'connection');
  });

  it('keeps pictures lazy until idle, then loads the visible ones on the page', () => {
    const { loading } = renderPage();
    expect(loading('shown')).toBe('lazy');

    runIdle?.();
    expect(loading('shown')).toBe('eager');
    expect(loading('hidden')).toBe('lazy');
    expect(loading('outside')).toBe('lazy');
  });

  it('waits for the page to finish loading first', () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const { loading } = renderPage();
    expect(runIdle).toBeUndefined();

    window.dispatchEvent(new Event('load'));
    runIdle?.();
    expect(loading('shown')).toBe('eager');
  });

  it('leaves lazy loading alone for visitors who save data', () => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: true },
    });
    const { loading } = renderPage();
    expect(runIdle).toBeUndefined();
    expect(loading('shown')).toBe('lazy');
  });
});
