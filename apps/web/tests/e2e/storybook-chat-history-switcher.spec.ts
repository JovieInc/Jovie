import { expect, test } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  for (const story of ['saved', 'new-chat', 'empty']) {
    test(`chat sidebar ${story} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({
        width: story === 'new-chat' ? 1470 : 1440,
        height: 920,
      });
      await page.addInitScript(
        value => localStorage.setItem('jovie-theme-storybook', value),
        theme
      );
      await page.goto(
        `/iframe.html?id=chat-sidebar-index--${story}&viewMode=story`
      );
      const filter = page.getByRole('searchbox', { name: 'Filter chats' });

      await expect(page.getByTestId('chat-history-trigger')).toHaveCount(0);
      const index = page.locator('[data-sidebar-contextual-index]');
      if (story === 'empty') {
        await expect(filter).toHaveCount(0);
        await expect(index.getByText('No chats yet')).toHaveCount(0);
        await expect(
          index.locator('[data-sidebar-contextual-list]')
        ).toHaveText('');
        await expect(page.getByPlaceholder('Ask Jovie anything')).toBeVisible();
      } else {
        await expect(filter).toBeVisible();
        const rows = page.getByTestId('chat-contextual-index');
        await expect(rows.getByText('Today')).toBeVisible();
        await expect(rows.getByText('Earlier')).toBeVisible();
        await expect(rows.getByRole('link')).toHaveCount(9);
        const menu = rows.getByRole('button', { includeHidden: true }).first();
        const slot = menu.locator('..');
        await expect(slot).toHaveCSS('opacity', story === 'saved' ? '1' : '0');
        await rows.getByRole('link').first().focus();
        await expect(slot).toHaveCSS('opacity', '1');
        await menu.click();
        await page.mouse.move(900, 500);
        await expect(slot).toHaveCSS('opacity', '1');
        await page.keyboard.press('Escape');
        await filter.fill('venue');
        await expect(rows.getByRole('link')).toHaveCount(1);
        await filter.press('Escape');
        await expect(rows.getByRole('link')).toHaveCount(9);
      }
      await page.mouse.move(900, 500);
      await expect(page).toHaveScreenshot(`chat-index-${story}-${theme}.png`);
      if (story === 'empty') {
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByPlaceholder('Ask Jovie anything')).toBeVisible();
        await expect(page).toHaveScreenshot(
          `chat-index-empty-mobile-${theme}.png`
        );
      }
    });
  }
}
