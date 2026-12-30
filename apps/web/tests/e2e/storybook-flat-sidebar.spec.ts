import { expect, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellStory,
} from './utils/shell-navigation';

configureShellNavigation();

test.use({ colorScheme: 'dark' });

for (const story of ['dashboard', 'admin-operator']) {
  for (const [width, height] of [
    [1512, 949],
    [1440, 900],
    [1100, 700],
    [1024, 768],
    [390, 844],
  ] as const) {
    test(`${story} sidebar geometry at ${width}×${height}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(() =>
        localStorage.setItem('jovie-theme-storybook', 'dark')
      );
      await page.goto(
        `/iframe.html?id=organisms-unifiedsidebar--${story}&viewMode=story`
      );
      await waitForShellStory(page);
      await expect(page.locator('html')).toHaveClass(/\bdark\b/);
      const sidebarRoot =
        width === 390
          ? page.locator('[data-sidebar="sidebar"][data-mobile="true"]')
          : page.locator('[data-pen-sidebar]');
      if (width === 390) {
        await expect(sidebarRoot).toBeVisible();
      }
      const home = sidebarRoot.getByRole('link', { name: 'Home', exact: true });
      await expect(home).toBeVisible();
      if (story === 'admin-operator' && width >= 1024) {
        await expect(
          page.getByRole('list', { name: 'Lists', exact: true })
        ).toBeVisible();
      }
      const geometry = await page.evaluate(() => {
        const rail = document.querySelector('[data-pen-sidebar]');
        const nav = rail?.querySelector('[data-testid="ov-shell-nav"]');
        const group = rail?.querySelector(
          '[data-shell-sidebar-slot="groups"] [data-seam]'
        );
        const seams = Array.from(rail?.querySelectorAll('[data-seam]') ?? [])
          .filter(element => element.getBoundingClientRect().width > 0)
          .map(element => {
            const footerMark = element.classList.contains(
              'sidebar-footer-mark'
            );
            if (footerMark) {
              const word = element
                .querySelector('.sidebar-footer-wordmark')
                ?.getBoundingClientRect();
              // The open wordmark starts at the 16px icon's left edge.
              if (word?.width)
                return { x: word.left + 8, tag: element.tagName };
            }
            const box = element.getBoundingClientRect();
            const centered =
              element instanceof SVGElement ||
              element.hasAttribute('data-o-glyph') ||
              footerMark;
            const x = centered
              ? box.x + box.width / 2
              : box.x +
                (Number.parseFloat(getComputedStyle(element).paddingLeft) || 0);
            return { x, tag: element.tagName };
          });
        return {
          flat: Boolean(rail),
          seams,
          gap:
            nav && group
              ? group.getBoundingClientRect().top -
                nav.getBoundingClientRect().bottom
              : null,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      expect(geometry.overflow).toBe(false);
      if (width >= 1024) {
        expect(geometry.flat).toBe(true);
        expect(geometry.seams.length).toBeGreaterThan(3);
        // One seam on the folded rail's icon column (JOV-16959).
        for (const { tag, x } of geometry.seams) {
          expect(
            Math.abs(x - 26),
            `${tag} sidebar seam at x=${x}`
          ).toBeLessThanOrEqual(1);
        }
        if (story === 'admin-operator') {
          expect(geometry.gap).not.toBeNull();
          expect(geometry.gap!).toBeLessThanOrEqual(24);
        }
      }
      await page.screenshot({
        path: testInfo.outputPath(`${story}-${width}-dark.png`),
      });
    });
  }
}

for (const [width, height, inset] of [
  [1470, 920, 16],
  [390, 844, 12],
] as const) {
  test(`EntitySidebarShell aligns release headings and rows at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      '/iframe.html?id=organisms-releasesidebar-releasesidebar-states--error-loading-analytics&viewMode=story'
    );
    const rail = page.locator('[data-rail-phase="open"]:visible');
    await expect(rail.getByText('Analytics unavailable')).toBeVisible({
      timeout: 90_000,
    });
    const workspace = rail.locator('[data-right-rail-workspace]');
    const bounds = await workspace.boundingBox();
    expect(bounds).not.toBeNull();
    for (const label of [
      'Analytics unavailable',
      'jov.ie/example/midnight-echo',
      "Where it's live",
      'No DSP links yet.',
      'Details',
      'Audio',
      'Artwork',
      'Allow Downloads',
      'Lyrics',
      'Tasks',
    ]) {
      const row = workspace.getByText(label, { exact: true });
      await expect(row).toHaveCount(1);
      const box = await row.boundingBox();
      expect(box, label).not.toBeNull();
      expect(Math.round(box!.x - bounds!.x), label).toBe(inset);
    }
    for (const row of [
      rail.getByTestId('release-smart-link-control'),
      rail.getByTestId('release-live-card'),
      rail.getByTestId('release-artwork-settings-card'),
      rail.getByRole('switch', {
        name: 'Allow artwork downloads on public pages',
      }),
    ]) {
      const box = await row.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(bounds!.x + bounds!.width - box!.x - box!.width)).toBe(
        inset
      );
    }
  });
}
