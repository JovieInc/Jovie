/**
 * Responsive acceptance proof for the founder-approved canonical customer IA.
 *
 * Run:
 *   E2E_USE_TEST_AUTH_BYPASS=1 pnpm --filter @jovie/web exec playwright test tests/e2e/canonical-customer-shell-navigation.spec.ts --project=chromium
 *
 * @smoke
 */

import { expect, type Locator, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { setTestAuthBypassSession } from '../helpers/auth';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

test.use({ storageState: { cookies: [], origins: [] } });
test.skip(
  process.env.E2E_USE_TEST_AUTH_BYPASS !== '1',
  'Requires E2E_USE_TEST_AUTH_BYPASS=1'
);

// Canonical destinations are available to ordinary creators without rollout overrides.
const CANONICAL_LABELS = ['Home', 'Profile', 'Work', 'Audience'] as const;

const CANONICAL_HREFS = [
  APP_ROUTES.DASHBOARD,
  APP_ROUTES.PRESENCE,
  APP_ROUTES.LIBRARY,
  APP_ROUTES.CONTACTS_AUDIENCE,
] as const;

const DESKTOP_LINKS = [
  { label: 'Home', href: APP_ROUTES.DASHBOARD },
  { label: 'Work', href: APP_ROUTES.LIBRARY },
  { label: 'Audience', href: APP_ROUTES.CONTACTS_AUDIENCE },
  { label: 'Profile', href: APP_ROUTES.PRESENCE },
];

const FORBIDDEN_LABELS = [
  'Calendar',
  'Contacts',
  'Events',
  'Library',
  'Links',
  'Products',
  'Releases',
  'Tasks',
  'Videos',
] as const;

async function installStableShell(page: Page) {
  await page.addInitScript(() => {
    window.__JOVIE_CANONICAL_NAV_CLS__ = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as LayoutShift;
        if (!shift.hadRecentInput) {
          window.__JOVIE_CANONICAL_NAV_CLS__ =
            (window.__JOVIE_CANONICAL_NAV_CLS__ ?? 0) + shift.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

async function linkContract(links: Locator) {
  return links.evaluateAll(nodes =>
    nodes.map(node => ({
      label: node.textContent?.trim(),
      href: node.getAttribute('href'),
    }))
  );
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test('mobile navigation and canonical sidebar are stable at 375, 768, and 1440', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await installStableShell(page);
  await setTestAuthBypassSession(page, 'creator-ready');
  const chatWithProfileRail = `${APP_ROUTES.CHAT}?panel=profile`;
  await page.goto(
    `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(chatWithProfileRail)}`,
    { waitUntil: 'domcontentloaded' }
  );
  await expect(page.locator('[data-app-shell-frame="true"]')).toBeVisible({
    timeout: 30_000,
  });
  await page.evaluate(() => {
    window.__JOVIE_CANONICAL_NAV_CLS__ = 0;
  });

  for (const viewport of [
    { width: 375, height: 812 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(viewport);
    // The ?panel=profile deep link leaves the profile rail open. Below lg
    // it presents as a modal sheet whose focus boundary marks the shell
    // inert + aria-hidden, so landmark role queries cannot resolve while
    // it is up. Dismiss the sheet (a chat rail stays closed until its next
    // explicit action, JOV-7150) and assert the nav contract on the
    // exposed shell.
    await page.keyboard.press('Escape');
    await expect(page.locator('#shell-artist-profile-rail')).toHaveAttribute(
      'data-rail-phase',
      'closed'
    );
    // Durable receipt for the dismissal leg: the drawer's observed lifecycle
    // right after Escape. When the phase never reaches `closed`, the
    // received value in the matrix artifacts was the missing diagnostic.
    const dismissedRail = await page.evaluate(() => {
      const element = document.querySelector('#shell-artist-profile-rail');
      return {
        present: element !== null,
        railPhase: element?.getAttribute('data-rail-phase') ?? null,
        ariaModal: element?.getAttribute('aria-modal') ?? null,
        ariaHidden: element?.getAttribute('aria-hidden') ?? null,
      };
    });
    process.stdout.write(
      `${JSON.stringify({ name: 'mobile-rail-after-escape', viewport, observed: dismissedRail })}\n`
    );
    const tabs = page.getByRole('navigation', { name: 'Dashboard Tabs' });
    await expect(tabs).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Dashboard Navigation' })
    ).toBeHidden();

    const directLinks = tabs.getByRole('link');
    await expect(directLinks).toHaveCount(3);
    expect(await linkContract(directLinks)).toEqual(
      CANONICAL_LABELS.slice(0, 3).map((label, index) => ({
        label,
        href: CANONICAL_HREFS[index],
      }))
    );

    const before = await tabs.boundingBox();
    const more = tabs.getByRole('button', { name: 'More options' });
    await more.focus();
    await page.keyboard.press('Enter');
    const expanded = page.getByRole('navigation', {
      name: 'Expanded Navigation Menu',
    });
    await expect(expanded).toBeVisible();
    const expandedLinks = expanded.getByRole('link');
    // Utility rows: Public Profile (any creator with a handle, since #16320)
    // then Settings.
    await expect(expandedLinks).toHaveCount(6);
    await expect(expandedLinks.first()).toBeFocused();
    const expandedContract = await linkContract(expandedLinks);
    expect(expandedContract.slice(0, 4)).toEqual(
      CANONICAL_LABELS.map((label, index) => ({
        label,
        href: CANONICAL_HREFS[index],
      }))
    );
    expect(expandedContract[4]?.label).toBe('Public Profile');
    expect(expandedContract[4]?.href).toMatch(/^\/[^/]+$/);
    expect(expandedContract[5]).toEqual({
      label: 'Settings',
      href: APP_ROUTES.SETTINGS,
    });
    for (const label of FORBIDDEN_LABELS) {
      await expect(expanded.getByRole('link', { name: label })).toHaveCount(0);
    }

    await page.keyboard.press('Escape');
    await expect(expanded).toHaveCount(0);
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expect(tabs).toBeVisible();
    const tabsAfterCollapse = await tabs.boundingBox();
    // Receipt for the exact-box stability contract: both snapshots travel
    // with the run so a mismatch names the axis and the delta directly.
    process.stdout.write(
      `${JSON.stringify({ name: 'mobile-tabs-box', viewport, before, after: tabsAfterCollapse })}\n`
    );
    expect(tabsAfterCollapse).toEqual(before);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `canonical-customer-shell-${viewport.width}x${viewport.height}.png`
      ),
      fullPage: true,
    });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopNav = page.getByRole('navigation', {
    name: 'Dashboard Navigation',
  });
  await expect(desktopNav).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Dashboard Tabs' })
  ).toBeHidden();

  const primarySection = desktopNav.locator('[data-nav-section="primary"]');
  await expect(primarySection).toHaveCount(1);
  expect(await linkContract(primarySection.getByRole('link'))).toEqual(
    DESKTOP_LINKS
  );
  for (const label of FORBIDDEN_LABELS) {
    await expect(primarySection.getByRole('link', { name: label })).toHaveCount(
      0
    );
  }

  // The viewport change can still be settling the desktop rail. Measure
  // focus only after that transition completes.
  const leftRail = page.locator('#shell-left-rail');
  await expect(leftRail).toHaveAttribute('data-rail-phase', 'open');
  await desktopNav.evaluate(async nav => {
    const transitions = nav.getAnimations({ subtree: true });
    for (
      let parent = nav.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      transitions.push(...parent.getAnimations());
    }
    await Promise.allSettled(
      transitions
        .filter(animation =>
          Number.isFinite(animation.effect?.getComputedTiming().endTime)
        )
        .map(animation => animation.finished)
    );
  });
  const navBeforeFilter = await desktopNav.boundingBox();
  await desktopNav.getByRole('link', { name: 'Chat', exact: true }).focus();
  const navAfterFilter = await desktopNav.boundingBox();
  if (!navBeforeFilter || !navAfterFilter)
    throw new Error('Desktop navigation disappeared during focus');
  // Receipt for the focus-stability contract: both snapshots travel with the
  // run so a shift names its axis and magnitude (the focus-induced sub-pixel
  // movement was previously only visible as an opaque toEqual mismatch).
  process.stdout.write(
    `${JSON.stringify({ name: 'desktop-nav-box', before: navBeforeFilter, after: navAfterFilter })}\n`
  );
  // Focus must not move the nav's box by a layout-relevant amount. Firefox
  // reports the same box with device-pixel rounding deltas under half a CSS
  // pixel (e.g. x 7.93 -> 8), so pin the intent — no visible shift — with a
  // subpixel tolerance instead of exact deep equality.
  expect(Math.abs(navAfterFilter.x - navBeforeFilter.x)).toBeLessThanOrEqual(
    0.5
  );
  expect(Math.abs(navAfterFilter.y - navBeforeFilter.y)).toBeLessThanOrEqual(
    0.5
  );
  expect(
    Math.abs(navAfterFilter.width - navBeforeFilter.width)
  ).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(navAfterFilter.height - navBeforeFilter.height)
  ).toBeLessThanOrEqual(0.5);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('canonical-customer-shell-1440x900.png'),
    fullPage: true,
  });

  const cls = await page.evaluate(
    () => window.__JOVIE_CANONICAL_NAV_CLS__ ?? Number.POSITIVE_INFINITY
  );
  expect(cls).toBeLessThanOrEqual(0.01);

  await page.goto(APP_ROUTES.CONTACTS, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(new RegExp(`${APP_ROUTES.CONTACTS}$`));
  await expect(page.getByTestId('contacts-table')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/failed to load contacts/i)).toHaveCount(0);
});

declare global {
  interface LayoutShift extends PerformanceEntry {
    readonly hadRecentInput: boolean;
    readonly value: number;
  }

  interface Window {
    __JOVIE_CANONICAL_NAV_CLS__?: number;
  }
}
