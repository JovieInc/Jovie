import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES } from '../../components/features/home/homepage-profile-preview-fixture';
import {
  startOfProfileSurfaceLocalDay,
  toProfileSurfaceDateValue,
} from '../../components/features/profile/profile-surface-state';
import { expectNoDocumentOverflow } from './utils/mobile-overflow';
import { observeProfileAdmissionFailure } from './utils/profile-admission-diagnostics.mjs';
import {
  captureStill,
  waitForSettledProfile,
  waitForSettledProfileLayout,
} from './utils/profile-admission-layout';
import { registerProfileDesktopEdgeTests } from './utils/profile-desktop-edges-admission';
import {
  expectDesktopSurfaceBuildMatches,
  expectedPublicProfileLayout,
} from './utils/profile-desktop-surface';
import { certifyProfileModeHistory } from './utils/profile-mode-history';
import { registerProfileNameAdmissionTests } from './utils/profile-name-admission';
import { registerProfileOverviewColumnTests } from './utils/profile-overview-columns-admission';
import { registerProfileUtilityAdmissionTests } from './utils/profile-utility-admission';
import { auditPublicProfileLayout } from './utils/public-profile-layout-invariant';
import {
  installPublicRouteMocks,
  runDspInteraction,
} from './utils/public-surface-helpers';

const diagnostics = new WeakMap<object, () => Promise<void>>();

registerProfileUtilityAdmissionTests();

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`profile mode history survives Home refresh at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await certifyProfileModeHistory(page, testInfo, 'unfazed');
  });
}

test.beforeEach(({ page }) => {
  diagnostics.set(page, observeProfileAdmissionFailure(page));
});

test.afterEach(async ({ page }) => {
  await diagnostics.get(page)?.();
  diagnostics.delete(page);
});

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 390, height: 844 },
});

function getUpcomingFixtureVenue(now = new Date()) {
  // Match the profile surface's local-day boundary so the assertion follows
  // the browser's current-date filtering at midnight in the test environment.
  const today = startOfProfileSurfaceLocalDay(now).getTime();
  const upcoming = HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES.find(tourDate => {
    const start = toProfileSurfaceDateValue(tourDate.startDate);
    return (
      start !== null && startOfProfileSurfaceLocalDay(start).getTime() >= today
    );
  });

  if (!upcoming) {
    throw new Error(
      'The populated profile fixture must contain at least one upcoming event'
    );
  }

  return upcoming.venueName;
}

function intersectionArea(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number }
) {
  const width = Math.max(
    0,
    Math.min(left.x + left.width, right.x + right.width) -
      Math.max(left.x, right.x)
  );
  const height = Math.max(
    0,
    Math.min(left.y + left.height, right.y + right.height) -
      Math.max(left.y, right.y)
  );
  return width * height;
}

test.describe('public profile browser admission', () => {
  test('keeps direct claim intent through hydration, Escape, and profile modes', async ({
    page,
  }, testInfo) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const response = await page.goto(
      '/renders/profile-admission?layout=public&state=unclaimed-direct&claim=1&source=qr',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    await waitForSettledProfileLayout(page, 'compact');

    const compactShell = page.getByTestId('profile-compact-shell');
    const assertClaimIntent = async (mode: string) => {
      // Scoped: the armed desktop shell's no-morph paint also renders the
      // banner, so page-level locators resolve duplicates.
      await expect(compactShell.getByTestId('claim-banner-copy')).toContainText(
        'Your profile is ready. Claim it to start editing.'
      );
      await expect(
        compactShell.getByTestId('claim-banner-cta')
      ).toHaveAttribute('href', '/unfazed/claim?next=auth');
      await expect(page).toHaveURL(
        url =>
          url.pathname === '/unfazed' &&
          url.searchParams.get('claim') === '1' &&
          url.searchParams.get('source') === 'qr' &&
          url.searchParams.get('mode') === (mode === 'profile' ? null : mode)
      );
      await expect(page.getByTestId('profile-compact-surface')).toHaveAttribute(
        'data-mode',
        mode
      );
    };
    await assertClaimIntent('profile');

    const compactSurface = page.getByTestId('profile-compact-surface');
    const menu = compactSurface.getByRole('button', {
      name: 'Menu',
      exact: true,
    });
    await menu.click();
    await expect(page.getByTestId('profile-menu-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('profile-menu-drawer')).toBeHidden();
    await expect(menu).toBeFocused();
    await assertClaimIntent('profile');

    const nav = page.getByTestId('profile-bottom-nav');
    await nav.getByRole('button', { name: 'Events', exact: true }).click();
    await assertClaimIntent('tour');
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await assertClaimIntent('profile');
    await captureStill(page, testInfo, 'direct-claim-intent-preserved.png');
  });

  test('keeps direct claim intent on the desktop surface', async ({
    page,
  }, testInfo) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const response = await page.goto(
      '/renders/profile-admission?layout=public&state=unclaimed-direct&claim=1&source=qr',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    await waitForSettledProfileLayout(page, 'desktop');

    // The desktop banner (canonical chrome) carries the same claim intent.
    const banner = page.getByTestId('profile-desktop-banner');
    await expect(banner).toBeVisible();
    const assertClaimIntent = async (mode: string) => {
      await expect(banner.getByTestId('claim-banner-copy')).toContainText(
        'Your profile is ready. Claim it to start editing.'
      );
      await expect(banner.getByTestId('claim-banner-cta')).toHaveAttribute(
        'href',
        '/unfazed/claim?next=auth'
      );
      await expect(page).toHaveURL(
        url =>
          url.pathname === '/unfazed' &&
          url.searchParams.get('claim') === '1' &&
          url.searchParams.get('source') === 'qr' &&
          url.searchParams.get('mode') === (mode === 'profile' ? null : mode)
      );
      await expect(page.getByTestId('profile-desktop-surface')).toHaveAttribute(
        'data-mode',
        mode
      );
    };
    await assertClaimIntent('profile');

    // Desktop destinations are shareable links; compact keeps buttons.
    const surface = page.getByTestId('profile-desktop-surface');
    const nav = surface.getByRole('navigation', { name: 'Profile Navigation' });
    await nav.getByRole('link', { name: 'Events', exact: true }).click();
    await assertClaimIntent('tour');
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await assertClaimIntent('profile');
    await captureStill(
      page,
      testInfo,
      'direct-claim-intent-preserved-desktop.png'
    );
  });

  for (const viewport of [1179, 1180].map(width => ({
    width,
    layout: expectedPublicProfileLayout(width),
  }))) {
    test(`${viewport.width}px owns the expected public profile presentation`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: 932 });
      const response = await page.goto(
        '/renders/profile-admission?layout=public&state=unclaimed',
        { waitUntil: 'domcontentloaded' }
      );
      expect(response?.status()).toBe(200);

      const shell = page.getByTestId('public-profile-layout-shell');
      await expect(shell).toHaveAttribute('data-layout', viewport.layout);
      await expectDesktopSurfaceBuildMatches(page);
      await expect(
        page.getByTestId(
          viewport.layout === 'desktop'
            ? 'profile-desktop-surface'
            : 'profile-compact-shell'
        )
      ).toBeVisible();
      await expect(
        page.getByTestId(
          viewport.layout === 'desktop'
            ? 'profile-desktop-surface'
            : 'profile-compact-shell'
        )
      ).toHaveAttribute('data-interactive-ready', 'true');

      await waitForSettledProfile(page);

      if (viewport.layout === 'desktop') {
        await expect(page.getByTestId('profile-compact-shell')).toHaveCount(0);
        await expect(page.getByTestId('profile-bottom-nav')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('profile-compact-shell')).toBeVisible();
        await expect(page.getByTestId('profile-bottom-nav')).toBeVisible();
      }

      const audit = await auditPublicProfileLayout(page);
      expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
    });
  }

  for (const viewport of [1179, 1180, 1512].map(width => ({
    width,
    layout: expectedPublicProfileLayout(width),
  }))) {
    test(`${viewport.width}px canonical /unfazed owns its presentation`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: 932 });
      await installPublicRouteMocks(page);
      const response = await page.goto('/unfazed', {
        waitUntil: 'domcontentloaded',
      });
      expect(response?.status()).toBe(200);

      const shell = page.getByTestId('public-profile-layout-shell');
      await expect(shell).toHaveAttribute('data-layout', viewport.layout);
      const readySurface = page.getByTestId(
        viewport.layout === 'desktop'
          ? 'profile-desktop-surface'
          : 'profile-compact-shell'
      );
      await expect(readySurface).toBeVisible();
      await expect(readySurface).toHaveAttribute(
        'data-interactive-ready',
        'true'
      );
      await waitForSettledProfile(page);

      if (viewport.layout === 'desktop') {
        await expect(page.getByTestId('profile-compact-shell')).toHaveCount(0);
        await expect(page.getByTestId('profile-bottom-nav')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('profile-compact-shell')).toBeVisible();
        await expect(page.getByTestId('profile-bottom-nav')).toBeVisible();
      }

      const audit = await auditPublicProfileLayout(page);
      expect(audit.claimCtaLineCount).toBe(1);
      expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
    });
  }

  test('1512px public route blocks the founder-reported compact desktop hybrid', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1512, height: 932 });
    const response = await page.goto(
      '/renders/profile-admission?layout=public&state=unclaimed',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);

    const shell = page.getByTestId('public-profile-layout-shell');
    const desktop = page.getByTestId('profile-desktop-surface');
    await expect(shell).toHaveAttribute('data-layout', 'desktop');
    await expect(desktop).toBeVisible();
    await expect(desktop).toHaveAttribute('data-interactive-ready', 'true');
    await waitForSettledProfile(page);

    const desktopGeometry = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>(
        '.public-profile-layout-frame'
      );
      const contentMax = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--ds-public-content-max'
        )
      );
      return {
        actualWidth: frame?.getBoundingClientRect().width ?? null,
        expectedWidth: Math.min(window.innerWidth, contentMax),
      };
    });
    expect(desktopGeometry.actualWidth).not.toBeNull();
    expect(
      Math.abs(desktopGeometry.actualWidth! - desktopGeometry.expectedWidth)
    ).toBeLessThanOrEqual(1);

    const audit = await auditPublicProfileLayout(page);
    expect(audit.claimCtaLineCount).toBe(1);
    expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
    await expect(page.getByTestId('profile-compact-shell')).toHaveCount(0);
    await expect(page.getByTestId('profile-bottom-nav')).toHaveCount(0);
    await testInfo.attach('public-profile-desktop-1512.png', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });
  });

  test('1440px desktop surface locks the canonical Pen frame D9kdx presentation', async ({
    page,
  }, testInfo) => {
    // Founder steer, Nov 9 2026 (JOV-11623): the Nov 8 design-first manifest
    // (docs/pen-stills/golden-path/manifest.json, frame D9kdx "Public profile
    // / Desktop ≥1180 — CANONICAL") supersedes the 2026-09-26 phone-column
    // lock — the desktop presentation is the shipped one.
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const response = await page.goto(
      '/renders/profile-admission?layout=public&state=unclaimed',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    await waitForSettledProfileLayout(page, 'desktop');
    await expectDesktopSurfaceBuildMatches(page);

    // D9kdx "Top chrome": pill navigation with the four primary tabs plus the
    // more menu; the phone bottom nav never presents at desktop widths.
    const chrome = page.getByTestId('profile-desktop-top-chrome');
    await expect(chrome).toBeVisible();
    const nav = chrome.getByRole('navigation', { name: 'Profile Navigation' });
    for (const label of ['Home', 'Music', 'Events', 'About']) {
      await expect(
        nav.getByRole('link', { name: label, exact: true })
      ).toBeVisible();
    }
    await expect(
      chrome.getByRole('button', { name: 'Menu', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('profile-bottom-nav')).toHaveCount(0);

    // Home overview (JOV-17937): circular portrait and identity on top;
    // Selected work left, Pay and Events right. The admission fixture ships fan capture
    // off, so the Get updates row is legitimately absent here.
    const surface = page.getByTestId('profile-desktop-surface');
    await expect(surface).toHaveAttribute('data-mode', 'profile');
    const overview = page.getByTestId('profile-desktop-home-overview');
    await expect(overview).toBeVisible();
    const cover = page.getByTestId('profile-desktop-cover');
    await expect(cover).toBeVisible();
    const caption = overview.getByTestId('profile-desktop-caption');
    await expect(caption.getByTestId('profile-header')).toBeVisible();
    const secondary = page.getByTestId('profile-desktop-secondary-grid');
    await expect(
      secondary.getByText('Selected work', { exact: true })
    ).toBeVisible();
    await expect(
      secondary.getByRole('button', { name: 'View all', exact: true })
    ).toBeVisible();

    const geometry = await overview.evaluate(element => {
      const box = (testId: string) => {
        const rect = (
          element.querySelector(
            `[data-testid="${testId}"]`
          ) as HTMLElement | null
        )?.getBoundingClientRect();
        return rect
          ? {
              left: rect.left,
              width: rect.width,
              height: rect.height,
              top: rect.top,
              bottom: rect.bottom,
            }
          : null;
      };
      return {
        cover: box('profile-desktop-cover'),
        cards: box('profile-desktop-secondary-grid'),
      };
    });
    expect(geometry.cover, 'cover must render').not.toBeNull();
    expect(geometry.cards, 'cards column must render').not.toBeNull();
    // People are circular (Tim, 2026-12-23): the portrait is a circle in
    // the header above the work, on the same left edge.
    expect(geometry.cover!.width).toBeCloseTo(geometry.cover!.height, 0);
    expect(geometry.cover!.bottom).toBeLessThanOrEqual(geometry.cards!.top + 1);
    expect(
      Math.abs(geometry.cover!.left - geometry.cards!.left)
    ).toBeLessThanOrEqual(1);

    // The compact shell is fully unmounted at desktop widths.
    await expect(page.getByTestId('profile-compact-shell')).toHaveCount(0);

    const audit = await auditPublicProfileLayout(page);
    expect(audit.claimCtaLineCount).toBe(1);
    expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
    await testInfo.attach('public-profile-d9kdx-1440.png', {
      body: await page.screenshot({ fullPage: false }),
      contentType: 'image/png',
    });
  });

  test('1512px long-name claim CTA remains one line', async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 932 });
    const response = await page.goto(
      '/renders/profile-admission?layout=public&state=unclaimed&name=long',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    await waitForSettledProfileLayout(page, expectedPublicProfileLayout(1512));
    await waitForSettledProfile(page);

    const audit = await auditPublicProfileLayout(page);
    expect(audit.claimCtaLineCount).toBe(1);
    expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);

    const claimCta = page.getByTestId('claim-banner-cta');
    await expect(claimCta).toHaveAccessibleName(
      'Verify & Claim for The Extraordinary Midnight Radio Orchestra'
    );
    const claimGeometry = await claimCta.evaluate(element => {
      const label = element.querySelector<HTMLElement>(
        '[data-testid="claim-banner-cta-label"]'
      );
      const icon = element.querySelector<SVGElement>('svg');
      if (!label || !icon) return null;
      const ctaBox = element.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      const iconBox = icon.getBoundingClientRect();
      return {
        ctaWidth: ctaBox.width,
        ctaHeight: ctaBox.height,
        labelCenter: labelBox.top + labelBox.height / 2,
        iconCenter: iconBox.top + iconBox.height / 2,
      };
    });
    expect(claimGeometry).not.toBeNull();
    expect(claimGeometry!.ctaWidth).toBeGreaterThanOrEqual(44);
    expect(claimGeometry!.ctaHeight).toBeGreaterThanOrEqual(44);
    expect(
      Math.abs(claimGeometry!.labelCenter - claimGeometry!.iconCenter)
    ).toBeLessThanOrEqual(2);
  });

  const responsiveCases = [
    { width: 1179, height: 932 },
    { width: 1180, height: 932 },
    { width: 1512, height: 982 },
  ].map(({ width, height }) => {
    const layout = expectedPublicProfileLayout(width);
    return { id: `${width}-${layout}`, width, height, layout };
  });

  for (const fixture of responsiveCases) {
    test(`${fixture.id} enforces one responsive presentation`, async ({
      page,
    }, testInfo) => {
      await installPublicRouteMocks(page);
      await page.setViewportSize({
        width: fixture.width,
        height: fixture.height,
      });
      const response = await page.goto(
        '/renders/profile-admission?layout=public',
        {
          waitUntil: 'domcontentloaded',
        }
      );
      expect(response?.status()).toBe(200);
      await waitForSettledProfileLayout(page, fixture.layout);

      const audit = await auditPublicProfileLayout(page);
      expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
      await expect(page.getByTestId('profile-compact-shell')).toHaveCount(
        fixture.layout === 'compact' ? 1 : 0
      );
      const desktopSurface = page.getByTestId('profile-desktop-surface');
      if (fixture.layout === 'desktop') {
        await expect(desktopSurface).toHaveCount(1);
      } else {
        // JOV-6452: the desktop surface is server-rendered inside the
        // display:none desktop shell so a cold desktop paint never morphs —
        // on compact it must stay mounted but hidden.
        await expect(desktopSurface).toBeHidden();
      }
      if (fixture.layout === 'desktop') {
        await expect(
          page.getByRole('button', { name: 'Alerts', exact: true })
        ).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Get alerts' })
        ).toHaveCount(0);
      }
      await captureStill(page, testInfo, `${fixture.id}.png`);
      if (fixture.width === 1512) {
        const music = page
          .getByRole('navigation', { name: 'Profile Navigation' })
          .getByRole('link', { name: 'Music', exact: true });
        await music.click();
        await expect(music).toHaveAttribute('aria-current', 'page');
        const menu = page.getByRole('button', { name: 'Menu', exact: true });
        await menu.click();
        await expect(page.getByTestId('profile-menu-drawer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('profile-menu-drawer')).toBeHidden();
        await expect(menu).toBeFocused();
      }
    });
  }

  const eventsNavigationCases = [
    {
      id: 'populated-mobile-pointer',
      width: 390,
      height: 932,
      events: 'populated' as const,
      activation: 'pointer' as const,
    },
    {
      id: 'populated-desktop-keyboard',
      width: 1512,
      height: 982,
      events: 'populated' as const,
      activation: 'keyboard' as const,
    },
    {
      id: 'empty-mobile-keyboard',
      width: 390,
      height: 932,
      events: 'empty' as const,
      activation: 'keyboard' as const,
    },
    {
      id: 'empty-desktop-pointer',
      width: 1512,
      height: 982,
      events: 'empty' as const,
      activation: 'pointer' as const,
    },
  ] as const;

  for (const fixture of eventsNavigationCases) {
    test(`${fixture.id} Events destination contract`, async ({
      page,
    }, testInfo) => {
      await installPublicRouteMocks(page);
      await page.setViewportSize({
        width: fixture.width,
        height: fixture.height,
      });
      const response = await page.goto(
        `/renders/profile-admission?layout=public&state=claimed&events=${fixture.events}`,
        { waitUntil: 'domcontentloaded' }
      );
      expect(response?.status()).toBe(200);
      const layout = expectedPublicProfileLayout(fixture.width);
      await waitForSettledProfileLayout(page, layout);

      const surface = page.getByTestId(
        layout === 'desktop'
          ? 'profile-desktop-surface'
          : 'profile-compact-shell'
      );
      const navigation = surface.getByRole('navigation', {
        name: 'Profile Navigation',
      });
      const destinationRole = layout === 'desktop' ? 'link' : 'button';
      const eventsButton = navigation.getByRole(destinationRole, {
        name: 'Events',
        exact: true,
      });

      // JOV-14241: empty Events is hidden from nav and panels.
      if (fixture.events === 'empty') {
        await expect(eventsButton).toHaveCount(0);
        await expect(
          surface.getByTestId('profile-primary-tab-events-empty')
        ).toHaveCount(0);
        await captureStill(
          page,
          testInfo,
          `events-navigation-${fixture.id}-hidden.png`
        );
        return;
      }

      await expect(eventsButton).toBeVisible();
      await expect(
        navigation.getByRole(destinationRole, { name: 'Shows', exact: true })
      ).toHaveCount(0);
      if (layout === 'compact') {
        await expect(eventsButton).toHaveAttribute('aria-label', 'Events');
      }

      const geometry = await eventsButton.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const visibleViewportHeight =
          window.visualViewport?.height ?? window.innerHeight;
        const profileShell = element.closest<HTMLElement>(
          '[data-testid="profile-compact-shell"]'
        );
        const compactFrame = element.closest<HTMLElement>(
          '.public-profile-layout-frame--compact'
        );
        const tabBar = element.closest<HTMLElement>(
          '[data-testid="profile-tab-bar"]'
        );
        const profileViewport = element.closest<HTMLElement>(
          '[data-testid="public-profile-layout-shell"]'
        );
        return {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          viewportWidth: window.innerWidth,
          viewportHeight: visibleViewportHeight,
          layoutViewportHeight: window.innerHeight,
          pageScrollY: window.scrollY,
          profileShellBottom:
            profileShell?.getBoundingClientRect().bottom ?? null,
          compactFrameBottom:
            compactFrame?.getBoundingClientRect().bottom ?? null,
          tabBarBottom: tabBar?.getBoundingClientRect().bottom ?? null,
          profileViewportBottom:
            profileViewport?.getBoundingClientRect().bottom ?? null,
        };
      });
      await testInfo.attach(`events-navigation-${fixture.id}-geometry.json`, {
        body: JSON.stringify(geometry, null, 2),
        contentType: 'application/json',
      });
      console.log(
        `[Events geometry ${fixture.id}] ${JSON.stringify(geometry)}`
      );
      expect(geometry.width).toBeGreaterThanOrEqual(44);
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.top).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
      expect(
        geometry.bottom,
        `Events hit target geometry: ${JSON.stringify(geometry)}`
      ).toBeLessThanOrEqual(geometry.viewportHeight + 1);
      if (layout === 'compact') {
        const compactBoundaries = [
          ['profile viewport', geometry.profileViewportBottom],
          ['compact frame', geometry.compactFrameBottom],
          ['compact shell', geometry.profileShellBottom],
          ['bottom tab bar', geometry.tabBarBottom],
        ] as const;
        for (const [label, bottom] of compactBoundaries) {
          expect(bottom, `${label} bottom is measured`).not.toBeNull();
          expect(
            bottom ?? Number.POSITIVE_INFINITY,
            `${label} must stay inside the visible viewport: ${JSON.stringify(geometry)}`
          ).toBeLessThanOrEqual(geometry.viewportHeight + 1);
        }
      }
      await captureStill(
        page,
        testInfo,
        `events-navigation-${fixture.id}-home.png`
      );

      if (fixture.activation === 'keyboard') {
        await eventsButton.focus();
        await expect(eventsButton).toBeFocused();
        await page.keyboard.press('Enter');
      } else {
        await eventsButton.click();
      }

      await expect(page).toHaveURL(/\/unfazed\?mode=tour$/);
      await expect(eventsButton).toHaveAttribute('aria-current', 'page');
      const selected = surface.locator(
        layout === 'desktop'
          ? 'section[data-testid="profile-primary-tab-tour"]'
          : '[data-testid="profile-primary-tab-tour"]'
      );
      await expect(selected).toBeVisible();
      if (layout === 'desktop') {
        await expect(
          selected.getByRole('heading', { name: 'Events', exact: true })
        ).toBeVisible();
      }
      if (layout === 'compact') {
        await expect(selected.getByTestId('tour-drawer-list')).toBeVisible();
      }
      await expect(
        selected.getByText(getUpcomingFixtureVenue(), { exact: true })
      ).toBeVisible();

      await captureStill(
        page,
        testInfo,
        `events-navigation-${fixture.id}-selected.png`
      );
    });
  }

  for (const state of ['unclaimed', 'claimed', 'owner'] as const) {
    for (const width of [1179, 1180, 1512]) {
      test(`${state} ${width}px renders only actual banner space`, async ({
        page,
      }, testInfo) => {
        const hydrationErrors: string[] = [];
        page.on('pageerror', error => hydrationErrors.push(error.message));
        page.on('console', message => {
          if (
            message.type() === 'error' &&
            /hydrat|did not match|server rendered/i.test(message.text())
          )
            hydrationErrors.push(message.text());
        });
        await installPublicRouteMocks(page);
        await page.setViewportSize({
          width,
          height: width === 1512 ? 982 : 932,
        });
        await page.goto(
          `/renders/profile-admission?layout=public&state=${state}`
        );
        await waitForSettledProfileLayout(
          page,
          expectedPublicProfileLayout(width)
        );
        const wrappers = page.locator(
          '[data-testid="profile-desktop-banner"]:visible, [data-testid="profile-shell-banner"]:visible'
        );
        await expect(wrappers).toHaveCount(state === 'unclaimed' ? 1 : 0);
        expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
        expect(hydrationErrors).toEqual([]);
        if (state === 'claimed' && width === 1512) {
          await captureStill(page, testInfo, 'claimed-desktop-1512x982.png');
        }
      });
    }
  }

  test('deliberate red detects phantom banner reservation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1512, height: 932 });
    await page.goto('/renders/profile-admission?violation=phantom-banner');
    const audit = await auditPublicProfileLayout(page);
    expect(audit.violations.map(violation => violation.code)).toContain(
      'phantom_banner'
    );
  });

  test('deliberate red detects reserved space without a rendered banner', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1512, height: 932 });
    await page.goto('/renders/profile-admission?layout=public&state=claimed');
    await waitForSettledProfileLayout(page, 'desktop');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
    await page.getByTestId('profile-desktop-surface').evaluate(surface => {
      surface.style.marginTop = '68px';
    });
    const audit = await auditPublicProfileLayout(page);
    expect(audit.violations.map(violation => violation.code)).toContain(
      'banner_reserved_geometry'
    );
  });

  test('live resize transfers ownership exactly at 1180', async ({ page }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1179, height: 932 });
    await page.goto('/renders/profile-admission?layout=public', {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, 'compact');

    await page.setViewportSize({ width: 1180, height: 932 });
    await waitForSettledProfileLayout(page, 'desktop');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);

    await page.setViewportSize({ width: 1179, height: 932 });
    await waitForSettledProfileLayout(page, 'compact');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
  });

  test('live resize across desktop widths keeps one desktop surface mounted', async ({
    page,
  }) => {
    // Desktop counterpart of the retired phone-column no-remount guarantee:
    // resizing within desktop widths never swaps or remounts the surface.
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1180, height: 932 });
    await page.goto('/renders/profile-admission?layout=public', {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, 'desktop');
    await page
      .getByTestId('profile-desktop-shell')
      .evaluate(element => element.setAttribute('data-resize-probe', '1'));

    await page.setViewportSize({ width: 1512, height: 932 });
    await waitForSettledProfileLayout(page, 'desktop');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
    await expect(page.getByTestId('profile-desktop-surface')).toHaveCount(1);

    await page.setViewportSize({ width: 1180, height: 932 });
    await waitForSettledProfileLayout(page, 'desktop');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
    // Same DOM node throughout: resizing never swaps surfaces.
    await expect(page.getByTestId('profile-desktop-shell')).toHaveAttribute(
      'data-resize-probe',
      '1'
    );
  });

  for (const width of [1179, 1180, 1512]) {
    test(`${width}px server paint exposes no premature readiness`, async ({
      browser,
    }, testInfo) => {
      const context = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        javaScriptEnabled: false,
        viewport: { width, height: 932 },
      });
      try {
        const page = await context.newPage();
        const response = await page.goto(
          '/renders/profile-admission?layout=public&state=claimed'
        );
        expect(response?.status()).toBe(200);
        await expect(
          page.getByTestId('public-profile-layout-shell')
        ).toHaveCount(1);
        await expect(
          page.locator('[data-interactive-ready="true"]')
        ).toHaveCount(0);
        // JOV-6452: the server paints the real desktop surface (no
        // "Loading profile…" interstitial) and CSS picks the visible
        // breakpoint surface — the compact shell never presents a mobile
        // tab bar to desktop visitors.
        await expect(page.getByTestId('profile-desktop-loading')).toHaveCount(
          0
        );
        await expect(page.getByText('Loading profile…')).toHaveCount(0);
        if (width >= 1180) {
          // Canonical desktop build (JOV-11623 steer): the server paints the
          // desktop surface and it owns the viewport at >=1180px.
          await expect(
            page.getByTestId('profile-desktop-surface')
          ).toBeVisible();
          // The compact slot (mobile shell + tab bar) is clip-hidden by CSS
          // on server paint — it never presents visually to desktop visitors.
          const slotBox = await page
            .locator('.public-profile-layout-compact-slot')
            .boundingBox();
          expect(slotBox?.width).toBeLessThanOrEqual(1);
          expect(slotBox?.height).toBeLessThanOrEqual(1);
        } else {
          await expect(page.getByTestId('profile-compact-shell')).toBeVisible();
          await expect(
            page.getByTestId('profile-desktop-surface')
          ).toBeHidden();
        }
        await testInfo.attach(`server-paint-${width}`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
      } finally {
        await context.close();
      }
    });
  }

  test('desktop keeps the long-name Verify & Claim CTA coherent', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/renders/profile-admission?layout=public&name=long', {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, expectedPublicProfileLayout(1280));

    const audit = await auditPublicProfileLayout(page);
    expect(audit.claimCtaLineCount).toBe(1);
    expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
    await expect(page.getByTestId('claim-banner-cta')).toHaveAccessibleName(
      'Verify & Claim for The Extraordinary Midnight Radio Orchestra'
    );
  });

  registerProfileNameAdmissionTests();
  registerProfileOverviewColumnTests();
  registerProfileDesktopEdgeTests();

  test('deliberate red detects a desktop artist name escaping its cover', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/renders/profile-admission?layout=public&name=long', {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, 'desktop');
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);

    await page.getByTestId('profile-header').evaluate(header => {
      // The caption row is flex, so a wide header must also refuse to shrink
      // or the row absorbs it and nothing escapes.
      header.style.width = '200%';
      header.style.maxWidth = 'none';
      header.style.flexShrink = '0';
    });
    expect(
      (await auditPublicProfileLayout(page)).violations.map(
        violation => violation.code
      )
    ).toContain('artist_name_clipped');
  });

  test('captures the founder 3024x1964 retina state in its shipped presentation', async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      deviceScaleFactor: 2,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1512, height: 982 },
    });
    try {
      const page = await context.newPage();
      await installPublicRouteMocks(page);
      const response = await page.goto(
        '/renders/profile-admission?layout=public&state=unclaimed&name=long',
        { waitUntil: 'domcontentloaded' }
      );
      expect(response?.status()).toBe(200);
      await waitForSettledProfileLayout(
        page,
        expectedPublicProfileLayout(1512)
      );

      const audit = await auditPublicProfileLayout(page);
      expect(audit.claimCtaLineCount).toBe(1);
      expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
      const still = await captureStill(
        page,
        testInfo,
        'public-profile-founder-retina-3024x1964.png'
      );
      expect(still.readUInt32BE(16)).toBe(3024);
      expect(still.readUInt32BE(20)).toBe(1964);
    } finally {
      await context.close();
    }
  });

  test('desktop-width compact preview is labeled and keyboard-exitable', async ({
    page,
  }, testInfo) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1280, height: 932 });
    await page.goto('/renders/profile-admission?layout=preview', {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, 'compact');

    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
    await expect(page.getByTestId('profile-preview-label')).toHaveText(
      'Preview'
    );
    const exit = page.getByTestId('profile-preview-exit');
    await exit.focus();
    await expect(exit).toBeFocused();
    await expect(exit).toHaveAttribute('href', '/unfazed');
    await captureStill(page, testInfo, 'labeled-desktop-profile-preview.png');
  });

  test('deliberate red rejects the narrow desktop card, bottom nav, and wrapped claim CTA', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1512, height: 932 });
    const response = await page.goto(
      '/renders/profile-admission?violation=desktop-compact-shell',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);

    await expect(
      page.getByTestId('public-profile-layout-shell')
    ).toHaveAttribute('data-interactive-ready', 'true');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
    });

    const audit = await auditPublicProfileLayout(page);
    const codes = new Set(audit.violations.map(violation => violation.code));
    expect(codes.has('desktop_bottom_nav')).toBe(true);
    expect(codes.has('desktop_compact_shell')).toBe(true);
    expect(codes.has('unlabeled_preview')).toBe(true);
    expect(codes.has('claim_cta_wrap') || codes.has('claim_cta_overflow')).toBe(
      true
    );
  });
  test('keeps consent, PAC, dock, and DSP actions operable', async ({
    page,
  }, testInfo) => {
    const runtimeErrors: string[] = [];
    const pacEvents: Array<{ event?: string }> = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') runtimeErrors.push(message.text());
    });
    page.on('response', response => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(page.url()).origin &&
        response.status() >= 500
      ) {
        runtimeErrors.push(response.status() + ' ' + url.pathname);
      }
    });

    await installPublicRouteMocks(page);

    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function play() {
        this.dispatchEvent(new Event('play'));
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function pause() {
        this.dispatchEvent(new Event('pause'));
      };
      if (!sessionStorage.getItem('profile-admission-initialized')) {
        localStorage.removeItem('jv_cc');
        localStorage.removeItem('jovie_tracking_consent');
        sessionStorage.setItem('profile-admission-initialized', '1');
      }
    });
    await page.setExtraHTTPHeaders({
      'x-vercel-ip-country': 'DE',
      'x-vercel-ip-country-region': 'BE',
    });
    await page.context().addCookies([
      {
        name: 'jv_cc_required',
        value: '1',
        url: process.env.BASE_URL ?? 'http://localhost:3100',
        sameSite: 'Lax',
      },
    ]);
    await page.route('**/api/profile/capture-dismissal**', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          suppressed: false,
          sessionCount: 0,
          nextEligibleAt: null,
        }),
      })
    );
    await page.route('**/api/profile/pac-event', async route => {
      pacEvents.push(route.request().postDataJSON() as { event?: string });
      await route.fulfill({ status: 204, body: '' });
    });
    await page.route('**/api/profile/view', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.route('**/api/audience/**', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.route('**/api/track', route =>
      route.fulfill({ status: 200, body: '{}' })
    );
    await page.route('**/audio/profile-admission-preview.wav', route =>
      route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: Buffer.from(
          'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
          'base64'
        ),
      })
    );

    const response = await page.goto(
      '/renders/profile-admission?width=390&chrome=true',
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe('/renders/profile-admission');

    const surface = page.getByTestId('marketing-render-surface');
    const pac = surface.getByTestId('profile-pac');
    const dock = surface.getByTestId('profile-tab-bar');
    const banner = page.getByTestId('cookie-banner');
    await expect(surface).toBeVisible();
    await expect(pac).toBeVisible();
    await expect(dock).toBeVisible();
    await expect(banner).toBeVisible();
    await expect(banner).toHaveClass(
      /cookie-banner-card--above-public-profile-dock/
    );

    const [bannerBox, dockBox] = await Promise.all([
      banner.boundingBox(),
      dock.boundingBox(),
    ]);
    expect(bannerBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    expect(intersectionArea(bannerBox!, dockBox!)).toBe(0);

    const pacAction = pac.getByRole('link', { name: /Play Take Me Over/i });
    await expect(pacAction).toBeVisible();
    await pacAction.click();
    await expect
      .poll(() => pacEvents.some(event => event.event === 'pac_play_start'))
      .toBe(true);

    await banner.getByRole('button', { name: 'Reject all' }).click();
    await expect(banner).toBeHidden();
    await expect(pac).toBeVisible();
    const postRejectPacAction = pac.getByRole('link', {
      name: /Take Me Over/i,
    });
    await expect(postRejectPacAction).toBeVisible();
    await postRejectPacAction.click();
    await expect.poll(() => pacEvents.length).toBeGreaterThanOrEqual(2);

    await page.evaluate(() => {
      localStorage.removeItem('jv_cc');
      localStorage.removeItem('jovie_tracking_consent');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Accept all' }).click();
    await expect(banner).toBeHidden();
    await expect(pac).toBeVisible();
    const postAcceptPacAction = pac.getByRole('link', {
      name: /Take Me Over/i,
    });
    await expect(postAcceptPacAction).toBeVisible();
    await postAcceptPacAction.click();
    await expect.poll(() => pacEvents.length).toBeGreaterThanOrEqual(3);

    await expectNoDocumentOverflow(page, testInfo, 'profile admission mobile');
    await captureStill(page, testInfo, 'profile-admission-mobile.png', true);
    const accessibility = await new AxeBuilder({ page })
      .include('[data-testid="marketing-render-surface"]')
      .options(wcag22AaAxeOptions())
      .analyze();
    expect(accessibility.violations).toEqual([]);

    await page.goto(
      '/renders/profile-admission?width=390&chrome=true&mode=dsp',
      { waitUntil: 'domcontentloaded' }
    );
    await expect(surface).toBeVisible();
    await expect(page.getByTestId('profile-mode-drawer-listen')).toBeVisible();
    await expect(runDspInteraction(page)).resolves.toBe(true);
    expect(runtimeErrors).toEqual([]);
  });
  // JOVI-256: open tablet consent may overlap the action at rest, never trap it.
  for (const [size, height, query] of [
    ['900x1000 short', 1000, '&releases=none&events=empty'],
    ['900x700', 700, ''],
    ['red', 700, '&releases=none&events=empty'],
  ] as const) {
    test(`tablet consent keeps the action reachable: ${size} (JOVI-256)`, async ({
      page,
    }) => {
      await installPublicRouteMocks(page);
      await page.setExtraHTTPHeaders({ 'x-vercel-ip-country': 'DE' });
      await page.setViewportSize({ width: 900, height });
      await page.goto(
        `/renders/profile-admission?layout=public&consent=open${query}`
      );
      await waitForSettledProfileLayout(page, 'compact');
      if (size === 'red') {
        await page.addStyleTag({
          content:
            '.profile-content-scroll-region { padding: 0 !important; scroll-padding: 0 !important; }',
        });
      }
      const top = (selector: string) =>
        page
          .locator(selector)
          .last()
          .evaluate(e => e.getBoundingClientRect().toJSON());
      const banner = await top('[data-testid="cookie-banner"]');
      const under = async (selector: string) =>
        (await top(selector)).bottom > banner.top;
      const action = '[data-testid="profile-pac"] :is(a, button):visible';
      const identity = await under('h1');
      await page.locator(action).last().focus();
      const focused = await under(action);
      await page
        .getByTestId('profile-content-scroll')
        .evaluate(e => e.scrollTo({ top: e.scrollHeight }));
      const scrolled = await under(action);
      const red = size === 'red';
      expect([identity, focused, scrolled]).toEqual([false, red, red]);
    });
  }
});
