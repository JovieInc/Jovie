import {
  type ConsoleMessage,
  expect,
  type Frame,
  type Page,
  type Request,
  type Response,
} from '@playwright/test';
import {
  createNavigationDiagnostics,
  navigationDiagnosticPath,
  reachedSidebarDestination,
  readNavigationShellState,
} from './dashboard-navigation-diagnostics';

/**
 * Click-driven dashboard navigation proof.
 *
 * `page.goto` proves a dashboard route renders on a full document load. It
 * never exercises the App Router's client-side transition, so a shell whose
 * sidebar links stop moving between pages still passes every goto-based tab
 * check. This helper clicks the sidebar's own links from the signed-in
 * dashboard and requires each click to reach its destination without a full
 * document reload.
 */

const SIDEBAR_LINK = 'a[data-navigation-item-id][href^="/app"]';
const MAX_DESTINATIONS = 4;
const ROUTE_CHANGE_TIMEOUT_MS = 15_000;
const CLICK_TIMEOUT_MS = 10_000;
// The first visible link only proves the shell has painted. Hydration and
// streamed boundaries can briefly swap the sidebar out, so read destinations
// until the settled sidebar shows enough of them (10 s at most).
const SIDEBAR_SETTLE_POLL_MS = 250;
const SIDEBAR_SETTLE_ATTEMPTS = 40;

export interface ClickNavigationResult {
  readonly href: string;
  readonly fromPath: string;
  readonly finalPath: string;
  readonly moved: boolean;
  readonly hardReload: boolean;
  readonly retried?: true;
  readonly clickError?: string;
  readonly topElementAtLink?: string;
  readonly diagnostics?: ReturnType<
    ReturnType<typeof createNavigationDiagnostics>['snapshot']
  >;
  readonly shellState?: ReturnType<typeof readNavigationShellState>;
}

function sidebarTargets(
  hrefs: readonly string[],
  startPath: string,
  origin: string
): string[] {
  const seen = new Set<string>([startPath]);
  const targets: string[] = [];
  for (const href of hrefs) {
    const path = pathOf(href, origin);
    if (seen.has(path)) continue;
    seen.add(path);
    targets.push(href);
    if (targets.length >= MAX_DESTINATIONS) break;
  }
  return targets;
}

function pathOf(href: string, origin: string): string {
  return new URL(href, origin).pathname;
}

async function describeTopElement(
  page: Page,
  selector: string
): Promise<string | undefined> {
  return page
    .evaluate(sel => {
      const link = document.querySelector(sel);
      if (!link) return 'link missing';
      const box = link.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2
      );
      if (!top) return 'nothing at link center';
      if (top === link || link.contains(top)) return 'link itself';
      const describe = (node: Element) => {
        const marks = ['data-testid', 'data-slot', 'data-sidebar', 'role']
          .map(name => (node.hasAttribute(name) ? `[${name}]` : ''))
          .join('');
        // Attribute values, IDs and classes can carry identity. Report only
        // known element types and marker presence, never arbitrary DOM text.
        const tag = node.tagName.toLowerCase();
        const safeTag = [
          'a',
          'button',
          'div',
          'span',
          'nav',
          'aside',
          'header',
          'main',
          'section',
          'svg',
          'path',
          'dialog',
          'input',
          'form',
        ].includes(tag)
          ? tag
          : 'element';
        return `${safeTag}${marks}`;
      };
      // Name the covering element and its nearest marked ancestors, so a
      // failure says which surface sits on the link, not just "div".
      const chain: string[] = [];
      for (
        let node: Element | null = top;
        node && chain.length < 4;
        node = node.parentElement
      )
        chain.push(describe(node));
      const rect = top.getBoundingClientRect();
      return `${chain.join(' < ')} @${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
    }, selector)
    .catch(() => undefined);
}

/**
 * Click up to four sidebar destinations in turn and fail with a diagnostic
 * (per-click outcome, the element covering the link, page errors) when any
 * click misses its exact destination or falls back to a hard reload.
 */
export async function assertSidebarClickNavigation(
  page: Page,
  origin: string,
  minDestinations = 2
): Promise<readonly ClickNavigationResult[]> {
  const errors: string[] = [];
  const onPageError = () => {
    if (errors.length < 10) errors.push('pageerror');
  };
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error' && errors.length < 10) {
      errors.push('console:error');
    }
  };
  let diagnostics: ReturnType<typeof createNavigationDiagnostics> | undefined;
  const onRequest = (request: Request) =>
    diagnostics?.recordRequest('request', request);
  const onResponse = (response: Response) =>
    diagnostics?.recordRequest(
      'response',
      response.request(),
      response.status()
    );
  const onRequestFinished = (request: Request) =>
    diagnostics?.recordRequest('finished', request);
  let clickTarget: string | undefined;
  let targetRequestAborted = false;
  let clickSource: URL | undefined;
  let leftSourcePath = false;
  const onRequestFailed = (request: Request) => {
    diagnostics?.recordRequest('failed', request);
    if (
      clickTarget &&
      request.method() === 'GET' &&
      request.resourceType() === 'fetch' &&
      /abort/i.test(request.failure()?.errorText ?? '')
    ) {
      const url = new URL(request.url());
      if (
        url.searchParams.has('_rsc') &&
        reachedSidebarDestination(url, clickTarget, origin)
      ) {
        targetRequestAborted = true;
      }
    }
  };
  const onFrameNavigated = (frame: Frame) => {
    if (frame === page.mainFrame() && diagnostics) {
      const url = new URL(frame.url());
      if (
        clickSource &&
        (url.origin !== clickSource.origin ||
          url.pathname !== clickSource.pathname)
      ) {
        leftSourcePath = true;
      }
      diagnostics.recordRoute(url.href);
    }
  };
  page.on('pageerror', onPageError);
  page.on('console', onConsole);
  page.on('request', onRequest);
  page.on('response', onResponse);
  page.on('requestfinished', onRequestFinished);
  page.on('requestfailed', onRequestFailed);
  page.on('framenavigated', onFrameNavigated);

  const results: ClickNavigationResult[] = [];
  try {
    // Start from a full document load of the dashboard, the way a returning
    // creator opens it, so the client runtime (router, monitoring SDK) boots
    // on a dashboard route rather than on the sign-in page.
    await page.reload({ waitUntil: 'domcontentloaded' });
    // Playwright visibility includes fixed-position links with no offset parent.
    const visibleLinks = page.locator(`${SIDEBAR_LINK}:visible`);
    await expect(
      visibleLinks.first(),
      'Dashboard sidebar links should render'
    ).toBeVisible({ timeout: 30_000 });
    const startPath = new URL(page.url()).pathname;
    let hrefs: string[] = [];
    let targets: string[] = [];
    for (let attempt = 0; attempt < SIDEBAR_SETTLE_ATTEMPTS; attempt += 1) {
      if (attempt > 0) await page.waitForTimeout(SIDEBAR_SETTLE_POLL_MS);
      hrefs = await visibleLinks.evaluateAll(nodes =>
        nodes.map(node => node.getAttribute('href') ?? '')
      );
      targets = sidebarTargets(hrefs, startPath, origin);
      if (targets.length >= minDestinations) break;
    }
    expect(
      targets.length,
      `Expected at least ${minDestinations} sidebar destinations, saw ${JSON.stringify(hrefs.map(href => navigationDiagnosticPath(href, origin)))}`
    ).toBeGreaterThanOrEqual(minDestinations);

    for (const href of targets) {
      const fromUrl = new URL(page.url());
      const fromPath = fromUrl.pathname;
      const selector = `${SIDEBAR_LINK.replace('[href^="/app"]', '')}[href="${href}"]`;
      await page.evaluate(() => {
        (window as unknown as { __jovieClickNav?: boolean }).__jovieClickNav =
          true;
      });
      const topElementAtLink = await describeTopElement(page, selector);
      diagnostics = createNavigationDiagnostics(origin);
      clickTarget = href;
      targetRequestAborted = false;
      clickSource = fromUrl;
      leftSourcePath = false;
      let clickError: string | undefined;
      const clickAndWait = async () => {
        await page
          .locator(`${selector}:visible`)
          .first()
          .click({ timeout: CLICK_TIMEOUT_MS })
          .catch(() => {
            clickError = 'click failed';
          });
        return page
          .waitForURL(
            url =>
              url.pathname !== fromPath &&
              reachedSidebarDestination(url, href, origin),
            { timeout: ROUTE_CHANGE_TIMEOUT_MS }
          )
          .then(() => true)
          .catch(() => false);
      };
      const isOriginalDocument = () =>
        page
          .evaluate(
            () =>
              (window as unknown as { __jovieClickNav?: boolean })
                .__jovieClickNav === true
          )
          .catch(() => false);
      let moved = await clickAndWait();
      // A canceled App Router fetch can leave the click on the original page.
      // Retry the same interaction once, using the original document sentinel.
      const retry =
        !moved &&
        !clickError &&
        targetRequestAborted &&
        (await isOriginalDocument()) &&
        !leftSourcePath &&
        page.url() === fromUrl.href;
      if (retry) moved = await clickAndWait();
      clickTarget = undefined;
      clickSource = undefined;
      const hardReload = moved && !(await isOriginalDocument());
      const shellState = await page
        .evaluate(readNavigationShellState, selector)
        .catch(() => undefined);
      results.push({
        href: navigationDiagnosticPath(href, origin),
        fromPath: navigationDiagnosticPath(fromPath, origin),
        finalPath: navigationDiagnosticPath(page.url(), origin),
        moved,
        hardReload,
        ...(retry ? { retried: true } : {}),
        ...(clickError ? { clickError } : {}),
        ...(topElementAtLink ? { topElementAtLink } : {}),
        diagnostics: diagnostics.snapshot(),
        ...(shellState ? { shellState } : {}),
      });
      if (!moved) break;
    }

    const failed = results.filter(
      result => !result.moved || result.hardReload || result.clickError
    );
    expect(
      failed,
      `Sidebar click navigation failed.\nResults: ${JSON.stringify(results)}\nPage errors: ${JSON.stringify(errors.slice(0, 10))}`
    ).toEqual([]);
    return results;
  } finally {
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
    page.off('request', onRequest);
    page.off('response', onResponse);
    page.off('requestfinished', onRequestFinished);
    page.off('requestfailed', onRequestFailed);
    page.off('framenavigated', onFrameNavigated);
  }
}
