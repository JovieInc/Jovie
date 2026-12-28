import type { Page } from '@playwright/test';
import { afterEach, expect, it, vi } from 'vitest';
import { SIGNUP_SCREENS } from './performance-route-manifest';
import {
  checkLimits,
  checkSamples,
  observe,
  read,
  walk,
} from './performance-signup';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('distinguishes a document navigation from new text painted after a click', async () => {
  const events: Record<string, unknown[]> = {
    paint: [{ name: 'first-contentful-paint', startTime: 240 }],
    'largest-contentful-paint': [{ startTime: 260 }],
    'layout-shift': [
      { startTime: 270, value: 0.001 },
      { startTime: 355, value: 0.2, hadRecentInput: true },
    ],
    element: [
      { startTime: 312, intersectionRect: { height: 5, width: 10 } },
      { startTime: 332, intersectionRect: { height: 20, width: 40 } },
    ],
  };
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      constructor(private readonly callback: (list: unknown) => void) {}
      observe({ type }: { type: string }) {
        this.callback({ getEntries: () => events[type] });
      }
    }
  );
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { responseStart: 9 } as PerformanceNavigationTiming,
  ]);
  observe();
  const node = document.createElement('section');
  node.innerHTML = '<h1>Pick your address</h1>';
  document.body.append(node);
  await Promise.resolve();
  expect(node.querySelector('h1')?.getAttribute('elementtiming')).toBe(
    'signup'
  );
  node.remove();
  window.signupLab.ready = 350;
  expect(read()).toEqual([240, 260, 0.001, 9]);
  window.signupLab.from = 300;
  expect(read()).toEqual([12, 32, 0, 50]);
  window.signupLab.from = 340;
  expect(() => read()).toThrow('Missing screen measurement');
});

it('requires complete batches and blocks slower medians and higher limits', () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const screens = Object.keys(
    SIGNUP_SCREENS
  ) as (keyof typeof SIGNUP_SCREENS)[];
  expect(screens).toHaveLength(10);
  const samples = Array.from(
    { length: 21 },
    () => new Map(screens.map(id => [id, [...SIGNUP_SCREENS[id]]] as const))
  );
  for (const sample of samples.slice(0, 10)) sample.set('paid', [1, 1, 0, 999]);
  checkSamples(samples);
  samples[10].set('paid', [1, 1, 0, 999]);
  expect(() => checkSamples(samples)).toThrow('Signup budget failures: paid');
  samples[0].delete('save');
  expect(() => checkSamples(samples)).toThrow('Incomplete lab samples');
  expect(() => checkSamples(samples.slice(1))).toThrow(
    'Incomplete lab samples'
  );
  checkLimits(SIGNUP_SCREENS);
  expect(() => checkLimits({ paid: [1, 1, 0, 1] })).toThrow(
    'raised signup limit: paid'
  );
  expect(() => checkLimits({ removed: [1, 1, 0, 1] })).toThrow(
    'raised signup limit: removed'
  );
});

// Replay distinct measurements at the browser boundary. This catches swapped
// screen labels, missing paints, and mismatched routes without a browser in unit CI.
it('assigns each paint to the screen that produced it', async () => {
  const paths: string[] = [];
  let sequence = 0;
  const locator = () => ({
    first: locator,
    locator,
    waitFor: vi.fn(),
    fill: vi.fn(),
    click: () => {
      sequence++;
    },
  });
  const page = {
    on: vi.fn(),
    route: vi.fn(),
    setDefaultTimeout: vi.fn(),
    addInitScript: vi.fn(),
    getByTestId: locator,
    getByText: locator,
    getByLabel: locator,
    getByRole: locator,
    locator,
    goto: (path: string) => {
      paths.push(path);
      sequence++;
    },
    evaluate: (fn: unknown) =>
      fn === read ? [sequence, sequence, 0, 1] : undefined,
  };
  const rows = await walk(page as unknown as Page);
  expect(paths).toEqual([
    '/start',
    '/start?resume=profile-ready',
    '/waitlist',
    '/onboarding/checkout',
    '/billing/success?session_id=cs_test_signup&plan_id=pro&source=onboarding',
  ]);
  expect(
    Object.fromEntries([...rows].map(([id, metrics]) => [id, metrics[0]]))
  ).toEqual({
    who: 1,
    artist: 2,
    address: 3,
    save: 4,
    email: 5,
    code: 6,
    live: 7,
    held: 8,
    checkout: 9,
    paid: 10,
  });
});
