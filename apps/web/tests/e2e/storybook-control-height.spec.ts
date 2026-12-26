import { expect, test } from '@playwright/test';

/**
 * Compact control height geometry (TIM-86).
 *
 * `apps/web/.storybook/stories/compact-control-height.stories.tsx` composes the
 * real consumers of `h-app-control-sm` (CompositeField size 'sm', the shared
 * toolbar button class, the workspace header action). The class only resolved
 * to 28px once `--spacing-app-control-sm` lived in the v4 theme that Tailwind
 * actually compiles, so measuring these boxes is the end-to-end proof that the
 * token reaches rendered product controls — the compiled-CSS guard in
 * `tests/unit/design-system/compact-control-height-css.test.ts` cannot see
 * geometry.
 */

const THEME_STORAGE_KEY = 'jovie-theme-storybook';
const STORY_ID = 'design-system-compact-control-height--composed-controls';
const CONTROL_HEIGHT_PX = 28;
const CONTROL_PADDING_X_PX = 10;

const FIXTURES = [
  '[data-control-fixture="composite-field"]',
  '[data-control-fixture="toolbar-button"]',
  'button[aria-label="Add release"]',
] as const;

test.describe('compact control height', () => {
  test('every compact control renders the 28px token height (dark)', async ({
    page,
  }) => {
    await page.addInitScript(
      ({ key, value }) => window.localStorage.setItem(key, value),
      { key: THEME_STORAGE_KEY, value: 'dark' }
    );
    await page.goto(`/iframe.html?id=${STORY_ID}&viewMode=story`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('#storybook-root')).not.toBeEmpty({
      timeout: 60_000,
    });
    await expect(page.locator('html')).toHaveClass(/dark/);

    for (const fixture of FIXTURES) {
      const control = page.locator(fixture);
      await expect(control).toBeVisible();
      const box = (await control.boundingBox())!;
      expect(
        Math.round(box.height),
        `${fixture} must use the compact control height token`
      ).toBe(CONTROL_HEIGHT_PX);
    }
  });

  test('the shared toolbar button keeps the control padding token (dark)', async ({
    page,
  }) => {
    await page.addInitScript(
      ({ key, value }) => window.localStorage.setItem(key, value),
      { key: THEME_STORAGE_KEY, value: 'dark' }
    );
    await page.goto(`/iframe.html?id=${STORY_ID}&viewMode=story`, {
      waitUntil: 'domcontentloaded',
    });
    const padding = await page
      .locator('[data-control-fixture="toolbar-button"]')
      .evaluate(element => {
        const styles = getComputedStyle(element);
        return {
          left: styles.paddingLeft,
          right: styles.paddingRight,
        };
      });
    expect(padding.left).toBe(`${CONTROL_PADDING_X_PX}px`);
    expect(padding.right).toBe(`${CONTROL_PADDING_X_PX}px`);
  });
});

for (const width of [390, 1470]) {
  test(`standard actions and header slots at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/iframe.html?id=${STORY_ID}&viewMode=story`);
    const rows = page.locator('[data-control-fixture="standard"]');
    await expect(rows).toHaveCount(4);
    const slot = page.locator('[data-control-fixture="header-slot"]');
    await expect(slot).toHaveCSS('height', '32px');
    for (const group of [slot, ...(await rows.all())]) {
      const header = group === slot;
      const controls = group.getByRole('button');
      await expect(controls).toHaveCount(header ? 1 : 2);
      await controls.first().focus();
      await expect(controls.first()).toBeFocused();
      for (const control of await controls.all()) {
        const geometry = await control.evaluate(button => {
          const face = button.getBoundingClientRect();
          const parent = button.parentElement!.getBoundingClientRect();
          const label = button.lastElementChild!.getBoundingClientRect();
          return {
            height: face.height,
            top: face.top - parent.top,
            bottom: parent.bottom - face.bottom,
            hit: getComputedStyle(button, '::before').height,
            fits:
              label.left >= face.left &&
              label.right <= face.right &&
              label.top >= face.top &&
              label.bottom <= face.bottom,
          };
        });
        expect(geometry).toEqual({
          height: header ? 28 : 32,
          top: header ? 2 : 4,
          bottom: header ? 2 : 4,
          hit: '44px',
          fits: true,
        });
      }
    }
  });
}
