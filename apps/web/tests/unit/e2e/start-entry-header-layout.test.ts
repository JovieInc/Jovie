import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installDelayedGuidanceLayoutProbe } from '../../e2e/utils/start-entry-layout';

let frames: FrameRequestCallback[];
let time: number;
let deliverEntries: PerformanceObserverCallback;

function paint(elapsed = 16) {
  time += elapsed;
  const pending = frames;
  frames = [];
  for (const callback of pending) callback(time);
}

beforeEach(() => {
  frames = [];
  time = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
    }
  );
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      static supportedEntryTypes = ['layout-shift'];
      constructor(callback: PerformanceObserverCallback) {
        deliverEntries = callback;
      }
      observe() {}
    }
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return {
        x: 0,
        y: Number(this.dataset.y ?? 0),
        width: Number(this.dataset.width ?? 120),
        height: Number(this.dataset.height ?? 20),
      } as DOMRect;
    }
  );
  document.body.innerHTML = '';
});

afterEach(() => {
  document.head.querySelectorAll('style').forEach(style => style.remove());
  delete window.__claimInitialLayout;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('identifies later header nodes and their geometry without recording their copy', () => {
  installDelayedGuidanceLayoutProbe(12);
  paint();
  expect(
    window.__claimInitialLayout?.headerFrames?.[0].nodes.header
  ).toMatchObject({
    present: false,
    rect: null,
  });
  document.body.innerHTML = `
    <div data-testid="onboarding-sign-in-header">
      <div data-header-leading data-width="342" data-height="20" data-y="30">
        <div data-testid="onboarding-start-step-rail"><ol><li>Find You</li></ol></div>
      </div>
    </div>`;
  paint();
  expect(
    window.__claimInitialLayout?.headerFrames?.at(-1)?.nodes
  ).toMatchObject({
    leading: { present: true, rect: { y: 30, height: 20, width: 342 } },
    hint: { present: false },
    options: { present: false },
  });
  const leading = document.querySelector<HTMLElement>('[data-header-leading]')!;
  Object.assign(leading.dataset, { width: '302', height: '64', y: '12' });
  leading.insertAdjacentHTML(
    'beforeend',
    '<p data-testid="onboarding-start-step-panel">Private draft description</p>'
  );
  leading.parentElement!.insertAdjacentHTML(
    'beforeend',
    '<div data-header-actions><button aria-haspopup="menu" data-width="28">Options</button></div>'
  );
  paint();
  expect(
    window.__claimInitialLayout?.headerFrames?.at(-1)?.nodes
  ).toMatchObject({
    leading: { rect: { y: 12, height: 64, width: 302 } },
    hint: { present: true, text: true },
    actions: { present: true, children: 1 },
    options: { present: true, rect: { width: 28 } },
  });
  paint();
  expect(window.__claimInitialLayout?.headerFrames).toHaveLength(3);
  expect(
    JSON.stringify(window.__claimInitialLayout?.headerFrames)
  ).not.toContain('Private draft description');
  paint(2000);
  leading.dataset.width = '200';
  paint();
  expect(window.__claimInitialLayout?.headerFrames).toHaveLength(3);
});

it('caps diagnostic snapshots without stopping the navigation-time CLS observer', () => {
  installDelayedGuidanceLayoutProbe(12);
  const header = document.createElement('div');
  header.dataset.testid = 'onboarding-sign-in-header';
  document.body.append(header);
  for (let width = 100; width < 140; width++) {
    header.dataset.width = String(width);
    paint();
  }
  expect(window.__claimInitialLayout?.headerFrames).toHaveLength(16);
  deliverEntries(
    {
      getEntries: () => [
        { value: 0.1, hadRecentInput: false, startTime: time },
      ],
    } as unknown as PerformanceObserverEntryList,
    {} as PerformanceObserver
  );
  expect(window.__claimInitialLayout?.total).toBe(0.1);
});
