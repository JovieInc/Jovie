import { expect, test } from '@playwright/test';

for (const path of ['/jovie', '/JoViE', '/chloe', '/CHloE']) {
  test(`${path} opens its canonical house profile`, async ({ page }) => {
    const response = await page.goto(`${path}?from=signature`);
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path.toLowerCase());
    expect(new URL(page.url()).searchParams.get('from')).toBe('signature');
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
      path.toLowerCase() === '/chloe' ? 'Chloe Virtual' : 'Jovie'
    );
  });
}
