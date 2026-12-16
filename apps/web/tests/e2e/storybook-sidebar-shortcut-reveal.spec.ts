import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

test.setTimeout(240_000);
test.use({ viewport: { width: 1440, height: 900 } });

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`sidebar shortcut labels at 1440px with motion set to ${reducedMotion}`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(
      '/iframe.html?id=organisms-appshellframe--sidebar-shortcut-reveal&viewMode=story'
    );

    const rail = page.locator('[data-app-shell-sidebar-mount]');
    const row = rail.getByRole('link', { name: /^Library\s*27d$/ });
    const label = row.locator('[data-shortcut-label]');
    const chip = row.getByText('27d').locator('..');
    const unboundChip = rail.getByText('9d');
    await expect(row).toHaveAttribute('aria-keyshortcuts', /^G [A-Z]$/, {
      timeout: 120_000,
    });
    // Storybook freezes transitions for screenshots. Verify the real CSS here.
    await page
      .locator('style[data-jovie-storybook-fixtures]')
      .evaluate(style => style.remove());
    await expect(label).toHaveCSS('opacity', '0');
    await expect(chip).toHaveCSS('opacity', '1');
    await expect(label).toHaveCSS('transition-property', 'opacity');
    await expect(label).toHaveCSS(
      'transition-duration',
      reducedMotion === 'reduce' ? '0s' : '0.12s'
    );
    const bounds = await row.boundingBox();
    const slotBounds = await label.locator('..').boundingBox();
    const restPath = testInfo.outputPath('rest.png');
    await rail.screenshot({ path: restPath });
    await testInfo.attach('rest.png', { path: restPath });

    await page.keyboard.down('Control');
    await page.keyboard.down('p');
    await expect(label).toHaveCSS('opacity', '1');
    await expect(chip).toHaveCSS('opacity', '0');
    await expect(unboundChip).toBeVisible();
    expect(await row.boundingBox()).toEqual(bounds);
    expect(await label.locator('..').boundingBox()).toEqual(slotBounds);
    const heldPath = testInfo.outputPath('held.png');
    await rail.screenshot({ path: heldPath });
    await testInfo.attach('held.png', { path: heldPath });

    await page.keyboard.up('Control');
    await page.keyboard.up('p');
    await expect(label).toHaveCSS('opacity', '0');
    await expect(chip).toHaveCSS('opacity', '1');
  });
}
