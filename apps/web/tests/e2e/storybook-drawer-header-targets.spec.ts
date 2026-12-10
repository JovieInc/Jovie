import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';

/**
 * TIM-263: below `lg` the drawer header shows the overflow trigger beside a
 * visible Close. Both keep a 44px tap target, so at a compact gap their targets
 * overlapped and axe (WCAG 2.2 `target-size`) reported the overflow trigger as
 * partially obscured. The track inspector is the reproduction: its title row
 * carries a copy control that the actions overlay used to underlap.
 *
 * The canonical 1280×900 gate cannot see below-`lg` chrome, so this pins the
 * phone canvas in both themes.
 */
const STORY =
  '/iframe.html?id=dashboard-organisms-releaseprovidermatrix-trackrow--track-tag-inspector&viewMode=story';

const PHONE = { width: 375, height: 812 };

async function openInspector(page: Page, theme: 'dark' | 'light') {
  await page.setViewportSize(PHONE);
  await page.addInitScript(
    value => localStorage.setItem('jovie-theme-storybook', value),
    theme
  );
  await page.goto(STORY);
  const header = page.locator('[data-testid="track-entity-header"]');
  await expect(header).toBeVisible({ timeout: 90_000 });
  await expect(
    header.getByRole('button', { name: 'More actions' })
  ).toBeVisible();
  await expect(page.getByTestId('drawer-header-close')).toBeVisible();
  return header;
}

async function targetSizeViolations(page: Page) {
  // The Storybook a11y addon shares the page's axe instance, so a run started
  // during ours is refused rather than merged. Wait it out; never skip the scan.
  for (let attempt = 1; ; attempt += 1) {
    try {
      const results = await new AxeBuilder({ page })
        .include('[data-testid="track-entity-header"]')
        .options(wcag22AaAxeOptions())
        .analyze();
      return results.violations.filter(
        violation => violation.id === 'target-size'
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('Axe is already running') || attempt >= 5) {
        throw error;
      }
      await page.waitForTimeout(500);
    }
  }
}

function centreDistance(a: Locator, b: Locator) {
  return Promise.all([a.boundingBox(), b.boundingBox()]).then(
    ([first, second]) => {
      if (!first || !second) throw new Error('missing control box');
      return Math.abs(
        first.x + first.width / 2 - (second.x + second.width / 2)
      );
    }
  );
}

for (const theme of ['dark', 'light'] as const) {
  test(`drawer header actions keep unobscured targets at 375px in ${theme}`, async ({
    page,
  }) => {
    const header = await openInspector(page, theme);
    const more = header.getByRole('button', { name: 'More actions' });
    const close = page.getByTestId('drawer-header-close');

    expect(await targetSizeViolations(page)).toEqual([]);

    expect(await centreDistance(more, close)).toBeGreaterThanOrEqual(44);

    const copy = header.getByRole('button', { name: 'Copy Title' });
    const [moreBox, copyBox] = await Promise.all([
      more.boundingBox(),
      copy.boundingBox(),
    ]);
    expect(moreBox).not.toBeNull();
    expect(copyBox).not.toBeNull();
    if (!moreBox || !copyBox) return;
    expect(copyBox.x + copyBox.width).toBeLessThanOrEqual(moreBox.x);

    await more.focus();
    await expect(more).toBeFocused();
    await close.focus();
    await expect(close).toBeFocused();
  });
}
