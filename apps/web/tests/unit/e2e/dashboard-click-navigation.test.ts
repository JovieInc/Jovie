import type { Page, Request } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { assertSidebarClickNavigation } from '@/tests/e2e/utils/dashboard-click-navigation';
import {
  createNavigationDiagnostics,
  MAX_NAVIGATION_EVENTS,
  navigationDiagnosticPath,
  reachedSidebarDestination,
  readNavigationShellState,
} from '@/tests/e2e/utils/dashboard-navigation-diagnostics';

vi.mock('@playwright/test', () => ({
  expect: (actual: unknown, message?: string) => {
    if (actual && typeof actual === 'object' && 'visible' in actual) {
      return { toBeVisible: async () => expect(actual.visible).toBe(true) };
    }
    return expect(actual, message);
  },
}));

const origin = 'https://exact-build.example.com';
const audienceHref = `${APP_ROUTES.CONTACTS}?tab=audience`;
const elementFromPoint = Object.getOwnPropertyDescriptor(
  document,
  'elementFromPoint'
);
type EventHandler = (event: unknown) => void;
interface MainFrameFixture {
  url: () => string;
}

function navigationFixture(
  destination: string,
  options: {
    href?: string;
    onClick?: (
      emit: (event: string, value: unknown) => void,
      frame: MainFrameFixture
    ) => void;
    hardReload?: boolean;
    beforeClickDestination?: string;
    clickError?: boolean;
    retryDestination?: string;
  } = {}
) {
  const href = options.href ?? audienceHref;
  const link = document.createElement('a');
  link.href = href;
  link.setAttribute('href', href);
  link.setAttribute('data-navigation-item-id', 'audience');
  Object.defineProperty(link, 'offsetParent', { value: document.body });
  document.body.replaceChildren(link);
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => link,
  });
  let currentUrl = new URL(APP_ROUTES.LIBRARY, origin).href;
  const frame = { url: () => currentUrl };
  const handlers = new Map<string, Set<EventHandler>>();
  const emit = (event: string, value: unknown) => {
    for (const handler of handlers.get(event) ?? []) handler(value);
  };
  const click = vi.fn(async () => {
    currentUrl = new URL(
      click.mock.calls.length > 1 && options.retryDestination
        ? options.retryDestination
        : destination,
      origin
    ).href;
    options.onClick?.(emit, frame);
    if (options.hardReload) {
      Reflect.deleteProperty(window, '__jovieClickNav');
    }
    if (options.clickError) throw new Error('private-click-error');
  });
  const locator = {
    visible: true,
    first: () => locator,
    click,
    evaluateAll: async (callback: (nodes: Element[]) => unknown) =>
      callback([link]),
  };
  let urlReads = 0;
  const page = {
    on: vi.fn((event: string, handler: EventHandler) => {
      const listeners = handlers.get(event) ?? new Set<EventHandler>();
      listeners.add(handler);
      handlers.set(event, listeners);
    }),
    off: vi.fn((event: string, handler: EventHandler) => {
      handlers.get(event)?.delete(handler);
    }),
    reload: vi.fn(async () => {}),
    waitForTimeout: vi.fn(async () => {}),
    locator: vi.fn(() => locator),
    url: () => {
      urlReads += 1;
      if (urlReads === 2 && options.beforeClickDestination) {
        currentUrl = new URL(options.beforeClickDestination, origin).href;
      }
      return currentUrl;
    },
    mainFrame: () => frame,
    evaluate: vi.fn(
      async (callback: (argument: unknown) => unknown, argument: unknown) =>
        callback(argument)
    ),
    waitForURL: vi.fn<Page['waitForURL']>(async matcher => {
      if (typeof matcher !== 'function')
        throw new Error('URL predicate required');
      if (!matcher(new URL(currentUrl))) throw new Error('Navigation timeout');
    }),
  };
  return { page, click, handlers };
}

function requestFixture(
  rawUrl: string,
  options: { method?: string; resource?: string; failure?: string } = {}
) {
  const sensitiveRead = vi.fn(() => {
    throw new Error('Diagnostics must not read request credentials or body');
  });
  const request = {
    url: () => rawUrl,
    method: () => options.method ?? 'GET',
    resourceType: () => options.resource ?? 'fetch',
    failure: () => ({ errorText: options.failure ?? 'net::ERR_ABORTED' }),
    timing: () => ({ responseEnd: 42.4 }),
    headers: sensitiveRead,
    allHeaders: sensitiveRead,
    postData: sensitiveRead,
  } as unknown as Request;
  return { request, sensitiveRead };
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

describe('sidebar click destination proof', () => {
  it.each([
    '/start',
    APP_ROUTES.DASHBOARD,
    APP_ROUTES.PRESENCE,
    APP_ROUTES.CONTACTS,
    `${APP_ROUTES.CONTACTS}?tab=contacts`,
    `${APP_ROUTES.CONTACTS}?tab=audience&tab=contacts`,
    `${APP_ROUTES.CONTACTS}?tab=audience&tab=audience`,
    `https://other-build.example.com${audienceHref}`,
  ])(
    'rejects a click that lands at the wrong destination: %s',
    async destination => {
      const { page, click } = navigationFixture(destination);
      await expect(
        assertSidebarClickNavigation(page as unknown as Page, origin, 1)
      ).rejects.toThrow('Sidebar click navigation failed');
      expect(click).toHaveBeenCalledExactlyOnceWith({ timeout: 10_000 });
      expect(page.waitForURL).toHaveBeenCalledExactlyOnceWith(
        expect.any(Function),
        {
          timeout: 15_000,
        }
      );
    }
  );

  it('accepts the intended pathname and required query with unrelated filter state', async () => {
    const { page, click, handlers } = navigationFixture(
      `${audienceHref}&sort=newest`
    );
    const results = await assertSidebarClickNavigation(
      page as unknown as Page,
      origin,
      1
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      moved: true,
      hardReload: false,
      finalPath: APP_ROUTES.CONTACTS,
    });
    expect(page.reload).toHaveBeenCalledExactlyOnceWith({
      waitUntil: 'domcontentloaded',
    });
    expect(click).toHaveBeenCalledTimes(1);
    expect(
      [...handlers.values()].every(listeners => listeners.size === 0)
    ).toBe(true);
  });

  it('still rejects a hard document reload at the intended destination', async () => {
    const { page } = navigationFixture(audienceHref, { hardReload: true });
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin, 1)
    ).rejects.toThrow('Sidebar click navigation failed');
  });

  it('rejects a no-op after an independent transition reaches the target before the click', async () => {
    const { page } = navigationFixture(audienceHref, {
      beforeClickDestination: audienceHref,
    });
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin, 1)
    ).rejects.toThrow('Sidebar click navigation failed');
  });

  it('rejects a failed click even when an independent transition reaches the target', async () => {
    const { page } = navigationFixture(audienceHref, { clickError: true });
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin, 1)
    ).rejects.toThrow('Sidebar click navigation failed');
  });

  it('still requires two sidebar destinations by default', async () => {
    const { page, click, handlers } = navigationFixture(audienceHref);
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin)
    ).rejects.toThrow('Expected at least 2 sidebar destinations');
    expect(click).not.toHaveBeenCalled();
    expect(
      [...handlers.values()].every(listeners => listeners.size === 0)
    ).toBe(true);
  });

  it('does not expose query values or arbitrary page and console errors in failure diagnostics', async () => {
    const privateValue = 'private-canary-identity-and-token';
    const { page } = navigationFixture(APP_ROUTES.LIBRARY, {
      href: `${audienceHref}&token=${privateValue}`,
      onClick: emit => {
        emit('pageerror', new Error(`identity=${privateValue}`));
        emit('console', {
          type: () => 'error',
          text: () => `Authorization: Bearer ${privateValue}`,
        });
      },
    });
    let failure = '';
    try {
      await assertSidebarClickNavigation(page as unknown as Page, origin, 1);
    } catch (error) {
      failure = error instanceof Error ? error.message : '';
    }
    expect(failure).toContain('Sidebar click navigation failed');
    expect(failure).not.toContain(privateValue);
    expect(failure).not.toContain('Authorization:');
  });

  it('records request outcomes and route changes, then removes every listener', async () => {
    const { request, sensitiveRead } = requestFixture(
      `${origin}${audienceHref}&_rsc=private-rsc&code=private-code`
    );
    const { page, handlers } = navigationFixture(audienceHref, {
      onClick: (emit, frame) => {
        emit('request', request);
        emit('response', { request: () => request, status: () => 200 });
        emit('requestfinished', request);
        emit('framenavigated', frame);
      },
    });
    const results = await assertSidebarClickNavigation(
      page as unknown as Page,
      origin,
      1
    );
    expect(results[0]?.diagnostics).toEqual({
      events: [
        {
          event: 'request',
          path: APP_ROUTES.CONTACTS,
          request: 0,
          method: 'GET',
          resource: 'fetch',
          rscQuery: true,
        },
        {
          event: 'response',
          path: APP_ROUTES.CONTACTS,
          request: 0,
          method: 'GET',
          resource: 'fetch',
          rscQuery: true,
          status: 200,
        },
        {
          event: 'finished',
          path: APP_ROUTES.CONTACTS,
          request: 0,
          method: 'GET',
          resource: 'fetch',
          rscQuery: true,
          durationMs: 42,
        },
        { event: 'route', path: APP_ROUTES.CONTACTS },
      ],
      dropped: 0,
    });
    expect(sensitiveRead).not.toHaveBeenCalled();
    expect(JSON.stringify(results)).not.toContain('private-');
    expect(
      [...handlers.values()].every(listeners => listeners.size === 0)
    ).toBe(true);
  });

  it.each([true, false])(
    'retries an aborted route request once and still requires navigation (recovers: %s)',
    async recovers => {
      const { request } = requestFixture(
        `${origin}${audienceHref}&_rsc=route-fetch`
      );
      const { page, click } = navigationFixture(APP_ROUTES.LIBRARY, {
        onClick: (emit, frame) => {
          emit('request', request);
          for (let count = 0; count < 2; count++) emit('framenavigated', frame);
          emit('response', { request: () => request, status: () => 200 });
          emit('requestfailed', request);
        },
        retryDestination: recovers ? audienceHref : APP_ROUTES.LIBRARY,
      });
      const result = assertSidebarClickNavigation(
        page as unknown as Page,
        origin,
        1
      );
      if (recovers) {
        await expect(result).resolves.toMatchObject([
          { moved: true, hardReload: false, retried: true },
        ]);
      } else {
        await expect(result).rejects.toThrow('Sidebar click navigation failed');
      }
      expect(click).toHaveBeenCalledTimes(2);
    }
  );

  it('does not retry when an unrelated prefetch aborts', async () => {
    const { request } = requestFixture(
      `${origin}${APP_ROUTES.PRESENCE}?_rsc=prefetch`
    );
    const { page, click } = navigationFixture(APP_ROUTES.LIBRARY, {
      onClick: emit => emit('requestfailed', request),
      retryDestination: audienceHref,
    });
    await expect(
      assertSidebarClickNavigation(page as unknown as Page, origin, 1)
    ).rejects.toThrow('Sidebar click navigation failed');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('bounds per-click diagnostics and preserves teardown when navigation fails', async () => {
    const { request } = requestFixture(`${origin}${APP_ROUTES.CONTACTS}`);
    const { page, handlers } = navigationFixture(APP_ROUTES.LIBRARY, {
      onClick: emit => {
        for (let index = 0; index < 80; index += 1) emit('request', request);
        emit('requestfailed', request);
      },
    });
    let message = '';
    try {
      await assertSidebarClickNavigation(page as unknown as Page, origin, 1);
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('Sidebar click navigation failed');
    expect(message).toContain('"dropped":49');
    expect(message.match(/"event":"request"/g)).toHaveLength(32);
    expect(message.length).toBeLessThan(8_000);
    expect(
      [...handlers.values()].every(listeners => listeners.size === 0)
    ).toBe(true);
  });
});

describe('bounded navigation metadata', () => {
  it('matches repeated required values exactly and rejects another origin', () => {
    const href = `${audienceHref}&segment=new&segment=returning`;
    expect(reachedSidebarDestination(new URL(href, origin), href, origin)).toBe(
      true
    );
    expect(
      reachedSidebarDestination(
        new URL(`${audienceHref}&segment=new`, origin),
        href,
        origin
      )
    ).toBe(false);
    expect(
      reachedSidebarDestination(
        new URL(`${href}&segment=new`, origin),
        href,
        origin
      )
    ).toBe(false);
    expect(
      reachedSidebarDestination(
        new URL(href, origin),
        `https://other.example.com${href}`,
        origin
      )
    ).toBe(false);
  });

  it('keeps only same-origin app, start, and auth request metadata', () => {
    const diagnostics = createNavigationDiagnostics(origin);
    for (const rawUrl of [
      `https://other.example.com${APP_ROUTES.CONTACTS}`,
      `${origin}/api/profile/audience-anon-cookie`,
      `${origin}/application/private-identity`,
      'invalid-url',
    ]) {
      diagnostics.recordRequest('request', requestFixture(rawUrl).request);
    }
    expect(diagnostics.snapshot()).toEqual({ events: [], dropped: 0 });
    const privateValue = 'private-identity-token';
    const { request, sensitiveRead } = requestFixture(
      `https://user:${privateValue}@exact-build.example.com/api/auth/callback/${privateValue}?code=${privateValue}#${privateValue}`,
      {
        method: privateValue,
        resource: privateValue,
        failure: `net::ERR_ABORTED ${privateValue}`,
      }
    );
    diagnostics.recordRequest('failed', request);
    expect(diagnostics.snapshot().events).toEqual([
      {
        event: 'failed',
        path: '/api/auth/[redacted]',
        request: 0,
        method: 'other',
        resource: 'other',
        rscQuery: false,
        failure: 'aborted',
        durationMs: 42,
      },
    ]);
    expect(sensitiveRead).not.toHaveBeenCalled();
    expect(JSON.stringify(diagnostics.snapshot())).not.toContain(privateValue);
  });

  it('caps route and request events together and does not retain arbitrary text', () => {
    const diagnostics = createNavigationDiagnostics(origin);
    for (let index = 0; index < 80; index += 1) {
      diagnostics.recordRoute(
        `${origin}${APP_ROUTES.CHAT}/private-${index}?token=private-query`
      );
    }
    expect(diagnostics.snapshot().events).toHaveLength(MAX_NAVIGATION_EVENTS);
    expect(diagnostics.snapshot().dropped).toBe(80 - MAX_NAVIGATION_EVENTS);
    expect(JSON.stringify(diagnostics.snapshot())).not.toContain('private-');
    expect(
      navigationDiagnosticPath(
        `${origin}${APP_ROUTES.START}?email=private-email`,
        origin
      )
    ).toBe(APP_ROUTES.START);
    expect(
      navigationDiagnosticPath(
        'https://private-host.example.com/private-user',
        origin
      )
    ).toBe('outside-origin');
  });

  it('classifies shell and link state without reading copy, IDs, or attribute values', () => {
    document.body.innerHTML = `
      <div data-app-shell-frame="private-identity">
        <a id="private-user" data-navigation-item-id="private-id" aria-current="page"
          data-navigation-pending="true" aria-busy="true" aria-disabled="true">private-copy</a>
      </div>`;
    const state = readNavigationShellState('a');
    expect(state).toEqual({
      shell: 'shell',
      shellFrames: 1,
      activeLinks: 1,
      linkPresent: true,
      pending: true,
      busy: true,
      disabled: true,
      active: true,
    });
    expect(JSON.stringify(state)).not.toContain('private-');
    document.body.innerHTML = '<form data-auth-email-code-step="email"></form>';
    expect(readNavigationShellState('a').shell).toBe('auth-form');
    document.body.innerHTML = '<div data-app-shell-placeholder="true"></div>';
    expect(readNavigationShellState('a').shell).toBe('placeholder');
    document.body.replaceChildren();
    expect(readNavigationShellState('a')).toMatchObject({
      shell: 'absent',
      linkPresent: false,
    });
  });
});
