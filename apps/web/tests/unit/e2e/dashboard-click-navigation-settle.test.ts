import type { Page } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { assertSidebarClickNavigation } from '@/tests/e2e/utils/dashboard-click-navigation';

vi.mock('@playwright/test', () => ({
  expect: (actual: unknown, message?: string) => {
    if (actual && typeof actual === 'object' && 'visible' in actual) {
      return { toBeVisible: async () => expect(actual.visible).toBe(true) };
    }
    return expect(actual, message);
  },
}));

const origin = 'https://exact-build.example.com';
const href = `${APP_ROUTES.CONTACTS}?tab=audience`;
const elementFromPoint = Object.getOwnPropertyDescriptor(
  document,
  'elementFromPoint'
);

// JOV-17681: on the exact staged build the first sidebar link painted, then
// every link was briefly hidden while the shell hydrated, and a one-shot read
// failed the production auth smoke with "saw []".
function settlingSidebar(emptyReads: number) {
  const link = document.createElement('a');
  link.setAttribute('href', href);
  link.setAttribute('data-navigation-item-id', 'audience');
  document.body.replaceChildren(link);
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => link,
  });
  let currentUrl = new URL(APP_ROUTES.LIBRARY, origin).href;
  const click = vi.fn(async () => {
    currentUrl = new URL(href, origin).href;
  });
  const locator = {
    visible: true,
    first: () => locator,
    click,
    evaluateAll: vi.fn(async (callback: (nodes: Element[]) => unknown) =>
      callback(
        locator.evaluateAll.mock.calls.length <= emptyReads ? [] : [link]
      )
    ),
  };
  const page = {
    on: vi.fn(),
    off: vi.fn(),
    reload: vi.fn(async () => {}),
    waitForTimeout: vi.fn(async () => {}),
    locator: vi.fn(() => locator),
    url: () => currentUrl,
    mainFrame: () => ({ url: () => currentUrl }),
    evaluate: vi.fn(
      async (callback: (argument: unknown) => unknown, argument: unknown) =>
        callback(argument)
    ),
    waitForURL: vi.fn<Page['waitForURL']>(async matcher => {
      if (typeof matcher !== 'function' || !matcher(new URL(currentUrl)))
        throw new Error('Navigation timeout');
    }),
  };
  return { page, click, locator };
}

afterEach(() => {
  document.body.replaceChildren();
  if (elementFromPoint) {
    Object.defineProperty(document, 'elementFromPoint', elementFromPoint);
  } else {
    Reflect.deleteProperty(document, 'elementFromPoint');
  }
  Reflect.deleteProperty(window, '__jovieClickNav');
  vi.restoreAllMocks();
});

describe('sidebar destinations after the shell settles', () => {
  it('waits while hydration briefly hides every sidebar link', async () => {
    const { page, click, locator } = settlingSidebar(2);
    const results = await assertSidebarClickNavigation(
      page as unknown as Page,
      origin,
      1
    );
    expect(results).toHaveLength(1);
    expect(locator.evaluateAll).toHaveBeenCalledTimes(3);
    expect(page.waitForTimeout).toHaveBeenCalledTimes(2);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('still fails after a bounded wait when the sidebar never shows links', async () => {
    const { page, click, locator } = settlingSidebar(Number.POSITIVE_INFINITY);
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin, 1)
    ).rejects.toThrow('Expected at least 1 sidebar destinations, saw []');
    expect(locator.evaluateAll).toHaveBeenCalledTimes(40);
    expect(click).not.toHaveBeenCalled();
  });
});
