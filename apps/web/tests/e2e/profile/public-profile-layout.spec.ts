import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  resetOwnedOutputDirectory,
  resolveFixedOwnedOutputDirectory,
} from '../../../scripts/owned-output-path';
import { expectTabsBetweenIdentityAndRail } from '../utils/profile-home-order-audit';
import { installPublicRouteMocks } from '../utils/public-surface-helpers';
import { waitForHydration } from '../utils/smoke-test-utils';

type LayoutViewport = {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly isMobile: boolean;
};

const PROFILE_HANDLE =
  process.env.PUBLIC_PROFILE_LAYOUT_HANDLE?.trim() || 'tim';
const APPROVAL_SCREENSHOTS =
  process.env.PROFILE_LAYOUT_APPROVAL_SCREENSHOTS === '1';
const CONFIGURED_APPROVAL_SCREENSHOT_DIR =
  process.env.PROFILE_LAYOUT_APPROVAL_DIR?.trim() ||
  '.context/public-profile-layout-approval';
const APPROVAL_OUTPUT_BASE = path.join(repoRoot(), '.context');
const APPROVAL_OUTPUT_SEGMENT = 'public-profile-layout-approval';
const APPROVAL_SCREENSHOT_DIR = resolveFixedOwnedOutputDirectory(
  APPROVAL_OUTPUT_BASE,
  APPROVAL_OUTPUT_SEGMENT,
  path.resolve(repoRoot(), CONFIGURED_APPROVAL_SCREENSHOT_DIR),
  'PROFILE_LAYOUT_APPROVAL_DIR'
);
const VIEWPORTS: readonly LayoutViewport[] = [
  { id: '320x568', width: 320, height: 568, isMobile: true },
  { id: '360x740', width: 360, height: 740, isMobile: true },
  { id: '375x667', width: 375, height: 667, isMobile: true },
  { id: '390x844', width: 390, height: 844, isMobile: true },
  { id: '414x896', width: 414, height: 896, isMobile: true },
  { id: '430x932', width: 430, height: 932, isMobile: true },
  { id: '768x1024', width: 768, height: 1024, isMobile: false },
  { id: '1024x768', width: 1024, height: 768, isMobile: false },
  { id: '1179x932', width: 1179, height: 932, isMobile: false },
  { id: '1180x932', width: 1180, height: 932, isMobile: false },
  { id: '1280x800', width: 1280, height: 800, isMobile: false },
  { id: '1440x900', width: 1440, height: 900, isMobile: false },
  { id: '1512x932', width: 1512, height: 932, isMobile: false },
];

const READY_SELECTORS = [
  '[data-testid="profile-compact-surface"]',
  '[data-testid="profile-desktop-surface"]',
  '[data-testid="profile-header"]',
  '[data-testid="profile-compact-shell"]',
] as const;

function repoRoot() {
  return process.cwd().endsWith('/apps/web')
    ? path.resolve(process.cwd(), '../..')
    : process.cwd();
}

async function waitForAnyVisible(page: Page, selectors: readonly string[]) {
  await expect
    .poll(
      async () => {
        for (const selector of selectors) {
          if (
            await page
              .locator(selector)
              .first()
              .isVisible()
              .catch(() => false)
          ) {
            return selector;
          }
        }
        return null;
      },
      {
        timeout: 60_000,
        message: `Expected one of these selectors to render: ${selectors.join(', ')}`,
      }
    )
    .not.toBeNull();
}

async function prepareProfilePage(page: Page, viewport: LayoutViewport) {
  await installPublicRouteMocks(page);
  await page.route('**/api/px', route =>
    route.fulfill({ status: 204, body: '' })
  );
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });

  const response = await page.goto(`/${PROFILE_HANDLE}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  expect(
    response?.status() ?? 0,
    `/${PROFILE_HANDLE} should load`
  ).toBeLessThan(500);
  await waitForHydration(page);
  await waitForAnyVisible(page, READY_SELECTORS);
  await page
    .waitForLoadState('networkidle', { timeout: 10_000 })
    .catch(() => {});
}

async function prepareProfileAdmissionFixture(
  page: Page,
  viewport: Pick<LayoutViewport, 'width' | 'height'>,
  longName = false
) {
  await installPublicRouteMocks(page);
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });

  const response = await page.goto(
    `/renders/profile-admission?layout=public${longName ? '&name=long' : ''}`,
    {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    }
  );
  expect(response?.status() ?? 0, 'profile admission fixture should load').toBe(
    200
  );
  await waitForHydration(page);
  await waitForAnyVisible(page, READY_SELECTORS);
  await page
    .waitForLoadState('networkidle', { timeout: 10_000 })
    .catch(() => {});
}

async function saveApprovalScreenshot(page: Page, viewport: LayoutViewport) {
  if (!APPROVAL_SCREENSHOTS) return;

  await page.screenshot({
    path: path.join(APPROVAL_SCREENSHOT_DIR, `${viewport.id}.png`),
    fullPage: false,
  });
}

async function collectLayoutMetrics(page: Page) {
  return page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const documentWidth = document.documentElement.scrollWidth;
    const bodyWidth = document.body.scrollWidth;
    const isVisibleBox = (element: HTMLElement | null) => {
      if (!element) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const shell = document.querySelector<HTMLElement>(
      '[data-testid="profile-compact-shell"]'
    );
    const desktopShell = document.querySelector<HTMLElement>(
      '[data-testid="profile-desktop-shell"]'
    );
    const activeShell = isVisibleBox(desktopShell)
      ? desktopShell
      : isVisibleBox(shell)
        ? shell
        : (shell ?? desktopShell);
    const compactCover = document.querySelector<HTMLElement>(
      '[data-testid="profile-cover"]'
    );
    const nav = document.querySelector<HTMLElement>(
      '[data-testid="profile-tab-bar"]'
    );
    const navRail = document.querySelector<HTMLElement>(
      '[data-testid="profile-bottom-nav"]'
    );
    const desktopCover = document.querySelector<HTMLElement>(
      '[data-testid="profile-desktop-cover"]'
    );
    const cover = isVisibleBox(desktopCover) ? desktopCover : compactCover;
    const desktopAlerts = document.querySelector<HTMLElement>(
      '[data-testid="profile-desktop-alerts-card"]'
    );
    const desktopSecondaryGrid = document.querySelector<HTMLElement>(
      '[data-testid="profile-desktop-secondary-grid"]'
    );
    const compactSurface = document.querySelector<HTMLElement>(
      '[data-testid="profile-compact-surface"]'
    );
    const desktopSurface = document.querySelector<HTMLElement>(
      '[data-testid="profile-desktop-surface"]'
    );
    const root = isVisibleBox(desktopSurface)
      ? desktopSurface
      : isVisibleBox(compactSurface)
        ? compactSurface
        : (compactSurface ?? desktopSurface ?? activeShell);

    const box = (element: HTMLElement | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
    };

    const visibleLargeImages = Array.from(
      activeShell?.querySelectorAll<HTMLImageElement>('img') ?? []
    )
      .map(img => {
        const rect = img.getBoundingClientRect();
        const style = window.getComputedStyle(img);
        return {
          alt: img.alt,
          width: rect.width,
          height: rect.height,
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          objectFit: style.objectFit,
        };
      })
      .filter(img => img.width >= 40 && img.height >= 40);

    const actionTargets = Array.from(
      document.querySelectorAll<HTMLElement>(
        [
          '[data-testid="profile-home-alerts-row"]',
          '[data-testid="profile-identity-get-updates"]',
          '[data-testid="profile-tab-bar"] button',
          '[data-testid="profile-desktop-surface"] nav button',
          '[data-testid="profile-desktop-surface"] button[aria-label="Menu"]',
          'article a',
          'article button',
        ].join(', ')
      )
    )
      .map(element => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return {
          label:
            element.getAttribute('aria-label') ??
            element.textContent?.replace(/\s+/g, ' ').trim() ??
            element.tagName,
          display: style.display,
          visibility: style.visibility,
          width: rect.width,
          height: rect.height,
        };
      })
      .filter(
        target =>
          target.display !== 'none' &&
          target.visibility !== 'hidden' &&
          target.width > 0 &&
          target.height > 0
      );

    const textTargets = Array.from(
      document.querySelectorAll<HTMLElement>(
        [
          '[data-testid="profile-header"]',
          '[data-testid="profile-identity-header"]',
          '[data-testid$="-title"]',
        ].join(', ')
      )
    ).map(element => ({
      testId: element.getAttribute('data-testid'),
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));

    const homeRail = document.querySelector<HTMLElement>(
      '[data-testid="profile-home-rail"]'
    );
    const homeContentColumn = document.querySelector<HTMLElement>(
      '.profile-home-content-column'
    );
    const featuredCards = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="profile-home-rail"] > [data-presentation="featured"]'
      )
    ).filter(isVisibleBox);
    const homeCarouselCount = document.querySelectorAll(
      '[data-testid="profile-home-carousel"]'
    ).length;

    const resolveCssLength = (
      owner: HTMLElement | null,
      customProperty: string
    ) => {
      if (!owner) return null;

      const probe = document.createElement('div');
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      probe.style.pointerEvents = 'none';
      probe.style.height = `var(${customProperty})`;
      owner.append(probe);
      const resolved = Number.parseFloat(window.getComputedStyle(probe).height);
      probe.remove();

      return Number.isFinite(resolved) ? resolved : null;
    };

    return {
      viewportWidth,
      viewportHeight,
      horizontalOverflow: Math.max(documentWidth, bodyWidth) - viewportWidth,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      root: box(root),
      shell: box(activeShell),
      cover: box(cover),
      media: box(
        document.querySelector<HTMLElement>(
          '[data-testid="profile-identity-portrait"]'
        )
      ),
      identity: box(
        document.querySelector<HTMLElement>(
          '[data-testid="profile-identity-header"]'
        )
      ),
      homeRail: box(homeRail),
      featuredCardCount: featuredCards.length,
      homeCarouselCount,
      homeContentColumnMarginBottom: homeContentColumn
        ? Number.parseFloat(
            window.getComputedStyle(homeContentColumn).marginBottom
          )
        : null,
      profileBottomNavHeight: resolveCssLength(
        root,
        '--profile-bottom-nav-height'
      ),
      desktopCover: box(desktopCover),
      desktopAlerts: box(desktopAlerts),
      desktopSecondaryGrid: box(desktopSecondaryGrid),
      nav: box(nav),
      navRail: box(navRail),
      visibleLargeImages,
      actionTargets,
      textTargets,
    };
  });
}

async function readSelectorGeometry(page: Page) {
  return page.evaluate(() => {
    const rail = document.querySelector<HTMLElement>(
      '[data-testid="profile-bottom-nav"]'
    );
    const lens = document.querySelector<HTMLElement>(
      '[data-testid="profile-bottom-nav-indicator"]'
    );
    const tabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '[data-testid="profile-bottom-nav"] button'
      )
    );

    if (!rail || !lens || tabs.length !== 4) return null;

    const box = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        centerX: rect.left + rect.width / 2,
      };
    };

    return {
      rail: box(rail),
      lens: box(lens),
      tabs: tabs.map(tab => ({
        label: tab.getAttribute('aria-label'),
        ...box(tab),
      })),
    };
  });
}

async function waitForSelectorAt(page: Page, activeIndex: number) {
  await expect(
    page.getByTestId('profile-bottom-nav-indicator')
  ).toHaveAttribute('data-active-index', String(activeIndex));
  await expect
    .poll(
      async () => {
        const geometry = await readSelectorGeometry(page);
        if (!geometry) return false;
        const target = geometry.tabs[activeIndex];
        return (
          Math.abs(geometry.lens.centerX - target.centerX) <= 0.75 &&
          Math.abs(geometry.lens.width - target.width) <= 0.75
        );
      },
      {
        timeout: 5_000,
        message: `Expected selector lens to settle on tab ${activeIndex}`,
      }
    )
    .toBe(true);

  const geometry = await readSelectorGeometry(page);
  expect(geometry).not.toBeNull();
  if (!geometry) throw new Error('profile selector geometry is unavailable');
  return geometry;
}

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Public profile /tim layout hardening @regression', () => {
  test.describe.configure({
    mode: APPROVAL_SCREENSHOTS ? 'serial' : 'default',
  });
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    if (!APPROVAL_SCREENSHOTS) return;

    await resetOwnedOutputDirectory(
      APPROVAL_OUTPUT_BASE,
      APPROVAL_OUTPUT_SEGMENT,
      'PROFILE_LAYOUT_APPROVAL_DIR'
    );
  });

  test('390x844 tab strip shows named icons in 44px targets above the card', async ({
    page,
  }) => {
    const viewport = VIEWPORTS.find(candidate => candidate.id === '390x844');
    expect(viewport).toBeDefined();
    await prepareProfilePage(page, viewport as LayoutViewport);

    const metrics = await collectLayoutMetrics(page);
    // JOV-17936: an in-page strip, not a 32px floating dock.
    expect(metrics.navRail?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(metrics.nav?.top ?? 0).toBeGreaterThanOrEqual(
      (metrics.identity?.bottom ?? 0) - 1
    );
    if (metrics.homeRail) {
      expect(metrics.nav?.bottom ?? 0).toBeLessThanOrEqual(
        metrics.homeRail.top + 1
      );
    }
    // Tim, Dec 23: icons, with the word as the accessible name.
    for (const name of ['Home', 'Music', 'About']) {
      const tab = page
        .getByTestId('profile-bottom-nav')
        .getByRole('button', { name, exact: true });
      await expect(tab).toHaveAttribute('aria-label', name);
      await expect(tab.locator('svg')).toHaveCount(1);
      await expect(tab).toHaveText('');
    }

    const tabNames = new Set(['Home', 'Music', 'Events', 'About']);
    const tabTargets = metrics.actionTargets.filter(target =>
      tabNames.has(target.label)
    );
    // Events shows only when the profile has events (JOV-14241).
    expect(tabTargets.length).toBeGreaterThanOrEqual(3);
    expect(tabTargets.length).toBeLessThanOrEqual(4);
    for (const target of tabTargets) {
      expect(
        target.width,
        `${target.label} should stay at least 44px wide`
      ).toBeGreaterThanOrEqual(44);
      expect(
        target.height,
        `${target.label} should stay at least 44px tall`
      ).toBeGreaterThanOrEqual(44);
    }
  });

  test('selector reaches both rail edges across canonical compact widths', async ({
    page,
  }, testInfo) => {
    const selectorViewports = VIEWPORTS.filter(viewport =>
      ['320x568', '390x844', '768x1024'].includes(viewport.id)
    );
    const tabNames = ['Home', 'Music', 'Events', 'About'] as const;

    for (const viewport of selectorViewports) {
      // The admission fixture renders the same canonical tab strip without
      // making geometry coverage depend on mutable artist or provider data.
      await prepareProfileAdmissionFixture(page, viewport);

      const positions = [];
      for (const [activeIndex, tabName] of tabNames.entries()) {
        if (activeIndex > 0) {
          await page
            .getByRole('button', { name: tabName, exact: true })
            .click();
        }
        const geometry = await waitForSelectorAt(page, activeIndex);
        positions.push(geometry);

        const target = geometry.tabs[activeIndex];
        expect(
          Math.abs(geometry.lens.centerX - target.centerX),
          `${viewport.id} ${tabName} lens should center on its 44px target`
        ).toBeLessThanOrEqual(0.75);
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }

      const first = positions[0];
      const last = positions[positions.length - 1];
      const bottomInset = first.rail.bottom - first.lens.bottom;

      // Tim, Dec 23: the active tab gets a short 2px line at the foot of its
      // 44px cell. The indicator spans its whole column, so Home starts on
      // the strip's left edge and About ends on its right.
      expect(Math.abs(bottomInset)).toBeLessThanOrEqual(0.75);
      expect(Math.abs(first.lens.height - 2)).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs(first.lens.left - first.rail.left),
        `${viewport.id} Home lens should start on the strip's left edge`
      ).toBeLessThanOrEqual(0.75);
      expect(
        Math.abs(last.rail.right - last.lens.right),
        `${viewport.id} About lens should end on the strip's right edge`
      ).toBeLessThanOrEqual(0.75);

      await page.evaluate(
        labels => {
          for (const label of labels) {
            document
              .querySelector<HTMLButtonElement>(
                `[data-testid="profile-bottom-nav"] button[aria-label="${label}"]`
              )
              ?.click();
          }
        },
        ['Home', 'Events', 'Music', 'About']
      );
      await waitForSelectorAt(page, 3);

      const screenshotPath = testInfo.outputPath(
        `jov-6571-selector-${viewport.id}.png`
      );
      await page.getByTestId('profile-bottom-nav').screenshot({
        path: screenshotPath,
      });
      await testInfo.attach(`jov-6571-selector-${viewport.id}`, {
        path: screenshotPath,
        contentType: 'image/png',
      });
    }
  });

  test('long identity stays bounded and keeps the featured card attached', async ({
    page,
  }, testInfo) => {
    const viewport = { width: 320, height: 568 };
    await prepareProfileAdmissionFixture(page, viewport, true);

    const name = page.getByTestId('profile-identity-link').locator('span');
    await expect(name).toBeVisible();
    await name.evaluate(element => {
      element.textContent =
        'Northwest Territories and the Pacific Northwest Collective';
    });

    const metrics = await collectLayoutMetrics(page);
    expect(metrics.media, 'edge fixture portrait is required').not.toBeNull();
    expect(
      metrics.identity,
      'edge fixture identity is required'
    ).not.toBeNull();
    expect(
      metrics.homeRail,
      'edge fixture home rail is required'
    ).not.toBeNull();

    const media = metrics.media;
    const identity = metrics.identity;
    const homeRail = metrics.homeRail;
    if (!media || !identity || !homeRail) {
      throw new Error('edge fixture lost a required mobile geometry node');
    }

    const nameGeometry = await page
      .getByTestId('profile-identity-link')
      .evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, height: rect.height };
      });

    expect(metrics.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(nameGeometry.left).toBeGreaterThanOrEqual(identity.left - 1);
    expect(nameGeometry.right).toBeLessThanOrEqual(identity.right + 1);
    expect(nameGeometry.height).toBeGreaterThanOrEqual(44);
    expect(media.width).toBeCloseTo(80, 0);
    expect(media.height).toBeCloseTo(80, 0);
    expectTabsBetweenIdentityAndRail(metrics, identity, homeRail);

    const screenshotPath = testInfo.outputPath(
      'profile-long-identity-320x568.png'
    );
    await page.screenshot({ path: screenshotPath, fullPage: false });
    await testInfo.attach('long-identity-320x568', {
      path: screenshotPath,
      contentType: 'image/png',
    });
  });

  test('200% text zoom keeps the portrait square and card ordering at narrow mobile', async ({
    page,
  }, testInfo) => {
    const viewport = { width: 320, height: 568 };
    await prepareProfileAdmissionFixture(page, viewport);
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(100);
    await expect
      .poll(
        () =>
          page
            .getByTestId('profile-compact-surface')
            .getAttribute('data-profile-overflow-mode'),
        { timeout: 5_000 }
      )
      .toBe('scroll');

    const metrics = await collectLayoutMetrics(page);
    expect(metrics.media, '200% fixture portrait is required').not.toBeNull();
    expect(
      metrics.identity,
      '200% fixture identity is required'
    ).not.toBeNull();
    expect(
      metrics.homeRail,
      '200% fixture home rail is required'
    ).not.toBeNull();

    const media = metrics.media;
    const identity = metrics.identity;
    const homeRail = metrics.homeRail;
    if (!media || !identity || !homeRail) {
      throw new Error('200% fixture lost a required mobile geometry node');
    }

    expect(metrics.horizontalOverflow).toBeLessThanOrEqual(1);
    // The portrait scales with text and stays a circle, never squashed.
    expect(Math.abs(media.width - media.height)).toBeLessThanOrEqual(1);
    expect(media.width).toBeGreaterThanOrEqual(80);
    expectTabsBetweenIdentityAndRail(metrics, identity, homeRail);

    const screenshotPath = testInfo.outputPath(
      'jov6254-text-zoom-200-320x568.png'
    );
    await page.screenshot({ path: screenshotPath, fullPage: false });
    await testInfo.attach('text-zoom-200-320x568', {
      path: screenshotPath,
      contentType: 'image/png',
    });
  });

  test('200% text zoom keeps the primary card and CTA keyboard reachable and clear of the tabs', async ({
    page,
  }) => {
    const viewport = { width: 320, height: 568 };
    await prepareProfileAdmissionFixture(page, viewport);
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(100);
    await expect
      .poll(
        () =>
          page
            .getByTestId('profile-compact-surface')
            .getAttribute('data-profile-overflow-mode'),
        { timeout: 5_000 }
      )
      .toBe('scroll');

    const pac = page.getByTestId('profile-pac');
    const action = pac.getByRole('link', { name: /^(Play|Listen)/i }).first();
    await expect(pac, '200% fixture primary card is required').toHaveCount(1);
    await expect(action, '200% fixture primary CTA is required').toHaveCount(1);
    await expect(action).toHaveAttribute('href', /^\//);

    await page.evaluate(() => {
      const link = document.querySelector<HTMLElement>(
        '[data-testid="profile-pac"] a[href]'
      );
      if (!link) throw new Error('200% fixture primary CTA is missing');
      const pageWindow = window as typeof window & {
        __jov6254PrimaryCtaActivated?: boolean;
      };
      pageWindow.__jov6254PrimaryCtaActivated = false;
      link.addEventListener(
        'click',
        event => {
          event.preventDefault();
          pageWindow.__jov6254PrimaryCtaActivated = true;
        },
        { once: true }
      );
    });

    // Focus is the browser's keyboard path: the containing public profile must
    // scroll the focused CTA into the viewport rather than leaving it behind a
    // zero-height content remainder or the fixed dock.
    await action.focus();
    await page.waitForTimeout(100);
    const reachability = await page.evaluate(() => {
      const read = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        };
      };
      const action = read('[data-testid="profile-pac"] a[href]');
      const pac = read('[data-testid="profile-pac"]');
      const dock = read('[data-testid="profile-tab-bar"]');
      const scrollHost =
        document.querySelector<HTMLElement>('.profile-viewport');
      const contentScroll = document.querySelector<HTMLElement>(
        '[data-testid="profile-content-scroll"]'
      );
      // JOV-17936: the tabs sit above the card in the page, so the focused
      // CTA must be on screen and never painted under the tab strip.
      const clearOfTabs = (rect: { top: number; bottom: number } | null) =>
        Boolean(
          rect &&
            dock &&
            (rect.top >= dock.bottom - 1 || rect.bottom <= dock.top)
        );
      const actionIsAboveDock = Boolean(
        action &&
          action.bottom > 0 &&
          action.bottom <= window.innerHeight + 1 &&
          action.top < window.innerHeight &&
          clearOfTabs(action) &&
          action.left >= -1 &&
          action.right <= window.innerWidth + 1
      );
      const pacIsAboveDock = Boolean(
        pac &&
          pac.bottom > 0 &&
          pac.top < window.innerHeight &&
          pac.top >= (dock?.bottom ?? 0) - 1
      );

      return {
        action,
        pac,
        dock,
        actionIsAboveDock,
        pacIsAboveDock,
        active:
          document.activeElement ===
          document.querySelector('[data-testid="profile-pac"] a[href]'),
        documentScrollTop: window.scrollY,
        documentScrollHeight: document.documentElement.scrollHeight,
        viewportScrollTop: scrollHost?.scrollTop ?? null,
        viewportScrollHeight: scrollHost?.scrollHeight ?? null,
        contentScrollTop: contentScroll?.scrollTop ?? null,
        contentScrollHeight: contentScroll?.scrollHeight ?? null,
      };
    });

    expect(reachability.active, 'keyboard focus should remain on the CTA').toBe(
      true
    );
    expect(
      reachability.actionIsAboveDock,
      JSON.stringify(reachability, null, 2)
    ).toBe(true);
    expect(
      reachability.pacIsAboveDock,
      JSON.stringify(reachability, null, 2)
    ).toBe(true);

    await action.press('Enter');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as typeof window & {
                __jov6254PrimaryCtaActivated?: boolean;
              }
            ).__jov6254PrimaryCtaActivated === true
        )
      )
      .toBe(true);
  });

  test('scopes overflow mode to mobile home and clears stale fitting state', async ({
    page,
  }) => {
    const viewport = { width: 320, height: 568 };
    await prepareProfileAdmissionFixture(page, viewport);
    const zoomStyle = await page.addStyleTag({
      content: 'html { font-size: 200%; }',
    });
    await page.evaluate(() => document.fonts.ready);

    const surface = page.getByTestId('profile-compact-surface');
    const surfaceRoot = page.locator('[data-testid="profile-compact-surface"]');
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBe('scroll');
    await expect
      .poll(() => surfaceRoot.getAttribute('data-mode'))
      .toBe('profile');

    await page
      .getByTestId('profile-tab-bar')
      .getByRole('button', { name: 'Music' })
      .click();
    await expect
      .poll(() => surfaceRoot.getAttribute('data-mode'))
      .toBe('listen');
    await expect(surface).not.toHaveAttribute('data-profile-overflow-mode');
    await expect(page.locator('[data-profile-mode]')).not.toHaveAttribute(
      'data-profile-overflow-mode'
    );

    await page
      .getByTestId('profile-tab-bar')
      .getByRole('button', { name: 'Home' })
      .click();
    await expect
      .poll(() => surfaceRoot.getAttribute('data-mode'))
      .toBe('profile');
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBe('scroll');

    // Removing the zoom alone must invalidate the measured identity geometry;
    // this exercises the ResizeObserver path without a remount or resize.
    await zoomStyle.evaluate(style => style.remove());
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBeNull();

    const secondZoomStyle = await page.addStyleTag({
      content: 'html { font-size: 200%; }',
    });
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBe('scroll');

    // A desktop resize must not measure or retain mobile overflow state. When
    // the viewport returns to mobile, the still-zoomed content is measured as
    // a fresh mobile-home decision.
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(surface).not.toHaveAttribute('data-profile-overflow-mode');
    await page.setViewportSize({ width: 320, height: 568 });
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBe('scroll');

    // Removing the zoom makes the same home surface fit again. Resize is kept
    // in the transition so the test exercises the invalidation path rather
    // than relying on a remount to clear state.
    await secondZoomStyle.evaluate(style => style.remove());
    await page.setViewportSize({ width: 320, height: 740 });
    await expect
      .poll(() => surface.getAttribute('data-profile-overflow-mode'))
      .toBeNull();
    await expect(page.locator('[data-profile-mode]')).not.toHaveAttribute(
      'data-profile-overflow-mode'
    );
  });

  test('long identity remains bounded in the compact desktop layout', async ({
    page,
  }) => {
    const viewport = { width: 1024, height: 768 };
    await prepareProfileAdmissionFixture(page, viewport, true);

    const name = page.getByTestId('profile-identity-link').locator('span');
    await expect(name).toBeVisible();
    await name.evaluate(element => {
      element.textContent =
        'Northwest Territories and the Pacific Northwest Collective';
    });

    const metrics = await collectLayoutMetrics(page);
    expect(
      metrics.identity,
      'compact desktop identity is required'
    ).not.toBeNull();
    expect(metrics.homeRail, 'compact desktop rail is required').not.toBeNull();

    const identity = metrics.identity;
    const homeRail = metrics.homeRail;
    if (!identity || !homeRail) {
      throw new Error('compact desktop fixture lost a required geometry node');
    }

    const nameGeometry = await page
      .getByTestId('profile-identity-link')
      .evaluate(element => {
        const rect = element.getBoundingClientRect();
        return {
          right: rect.right,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      });

    expect(metrics.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(nameGeometry.right).toBeLessThanOrEqual(identity.right + 1);
    expect(
      nameGeometry.scrollWidth - nameGeometry.clientWidth
    ).toBeLessThanOrEqual(2);
    // The wide desktop surface excludes the CSS-only desktop composition.
    expect(homeRail.top).toBeGreaterThanOrEqual(identity.bottom - 1);
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.id} has no layout collisions`, async ({ page }) => {
      await prepareProfilePage(page, viewport);

      const metrics = await collectLayoutMetrics(page);
      expect(metrics.viewportWidth).toBe(viewport.width);
      expect(
        metrics.horizontalOverflow,
        `${viewport.id} should not horizontally overflow`
      ).toBeLessThanOrEqual(1);
      expect(metrics.scrollX, `${viewport.id} should not scroll sideways`).toBe(
        0
      );

      expect(
        metrics.shell,
        `${viewport.id} shell should render`
      ).not.toBeNull();
      expect(
        metrics.cover,
        `${viewport.id} cover should render`
      ).not.toBeNull();
      expect(metrics.shell?.left ?? 0).toBeGreaterThanOrEqual(-1);
      expect(metrics.shell?.right ?? 0).toBeLessThanOrEqual(viewport.width + 1);
      // The compact profile leads with the 80px identity portrait; the
      // desktop shell (when shipped) keeps its independent 240px composition
      // floor.
      if (!viewport.isMobile && metrics.desktopCover) {
        expect(metrics.cover?.height ?? 0).toBeGreaterThanOrEqual(240);
      }

      if (viewport.isMobile) {
        expect(
          metrics.media,
          `${viewport.id} portrait is required`
        ).not.toBeNull();
        expect(
          metrics.identity,
          `${viewport.id} identity is required`
        ).not.toBeNull();
        expect(
          metrics.homeRail,
          `${viewport.id} home rail is required`
        ).not.toBeNull();

        const media = metrics.media;
        const identity = metrics.identity;
        const homeRail = metrics.homeRail;
        if (!media || !identity || !homeRail) {
          throw new Error(
            `${viewport.id} mobile layout is missing a required geometry node`
          );
        }

        expect(
          Math.abs(media.width - 80),
          `${viewport.id} portrait should be 80px`
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(media.height - 80),
          `${viewport.id} portrait should be 80px`
        ).toBeLessThanOrEqual(1);
        expectTabsBetweenIdentityAndRail(
          metrics,
          identity,
          homeRail,
          viewport.id
        );
        expect(
          metrics.featuredCardCount,
          `${viewport.id} should render one featured editorial card`
        ).toBe(1);
        expect(
          metrics.homeCarouselCount,
          `${viewport.id} should not restore the retired home carousel`
        ).toBe(0);
      }

      for (const image of metrics.visibleLargeImages) {
        expect(
          image.width,
          `${image.alt} should keep a visible rendered width`
        ).toBeGreaterThan(0);
        expect(
          image.height,
          `${image.alt} should keep a visible rendered height`
        ).toBeGreaterThan(0);
        expect(
          image.objectFit,
          `${image.alt} should preserve its rendered aspect ratio`
        ).not.toBe('fill');
        expect(
          image.objectFit,
          `${image.alt} should use an explicit fit mode`
        ).not.toBe('none');
        if (image.complete && image.naturalWidth > 0) {
          expect(
            image.naturalHeight,
            `${image.alt} loaded image should report intrinsic height`
          ).toBeGreaterThan(0);
        }
      }

      for (const target of metrics.actionTargets) {
        expect(
          target.height,
          `${viewport.id} action "${target.label}" should keep a 44px tap target`
        ).toBeGreaterThanOrEqual(44);
      }

      for (const text of metrics.textTargets) {
        expect(
          text.scrollWidth - text.clientWidth,
          `${viewport.id} text target ${text.testId ?? 'unknown'} should not clip horizontally`
        ).toBeLessThanOrEqual(2);
      }

      if (viewport.isMobile && metrics.nav) {
        expect(
          metrics.profileBottomNavHeight,
          `${viewport.id} should resolve --profile-bottom-nav-height`
        ).not.toBeNull();
        // JOV-17936: no dock, so the column reserves nothing outside its
        // scroll box.
        expect(
          metrics.homeContentColumnMarginBottom ?? 0,
          `${viewport.id} home content should reserve no dock outside its scroll box`
        ).toBeLessThanOrEqual(1);
      }

      if (metrics.desktopCover && metrics.desktopAlerts) {
        const separated =
          metrics.desktopCover.right <= metrics.desktopAlerts.left + 1 ||
          metrics.desktopCover.bottom <= metrics.desktopAlerts.top + 1 ||
          metrics.desktopAlerts.bottom <= metrics.desktopCover.top + 1;

        expect(
          separated,
          `${viewport.id} desktop cover should not overlap the alerts panel`
        ).toBe(true);
      }

      if (metrics.desktopCover && metrics.desktopSecondaryGrid) {
        const beside =
          metrics.desktopCover.right <= metrics.desktopSecondaryGrid.left + 1 ||
          metrics.desktopSecondaryGrid.top >= metrics.desktopCover.bottom - 1;
        expect(
          beside,
          `${viewport.id} desktop secondary content should not sit under the cover`
        ).toBe(true);
      }

      await saveApprovalScreenshot(page, viewport);
      // Desktop baselines capture the wide ProfileDesktopSurface.
      await expect(page).toHaveScreenshot(
        `tim-public-profile-${viewport.id}.png`,
        {
          fullPage: false,
        }
      );
    });
  }
});
