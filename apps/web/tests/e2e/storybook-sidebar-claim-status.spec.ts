import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();
test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

test('claim status is flat until hovered or focused', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=features-dashboard-molecules-claimstatuslink--proof-needed&viewMode=story'
  );
  const row = page.getByRole('link', { name: 'Confirm it’s you' });
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute('href', '/claim?state=status');
  const clear = 'rgba(0, 0, 0, 0)';
  await expect(row).toHaveCSS('background-color', clear);
  await expect(row).toHaveCSS('border-width', '0px');
  await expect(row).toHaveCSS('outline-style', 'none');
  await expect(row).toHaveCSS('box-shadow', 'none');
  await expect(row).toHaveCSS('padding', '8px');
  await expect(row).toHaveCSS('border-radius', '14px');
  const capture = async (state: string) => {
    await testInfo.attach(`claim-${state}-1440.png`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  };
  await capture('rest');
  await row.hover();
  await expect(row).not.toHaveCSS('background-color', clear);
  await capture('hover');
  await page.mouse.move(0, 0);
  await expect(row).toHaveCSS('background-color', clear);
  await page.keyboard.press('Tab');
  await expect(row).toBeFocused();
  await expect(row).not.toHaveCSS('background-color', clear);
});
