import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();
test.use({ colorScheme: 'dark' });

for (const width of [1470, 1440, 1024, 390]) {
  for (const story of ['whats-new', 'long-content-whats-new']) {
    test(`What’s new keeps its artwork and action at ${width}px (${story})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(
        `/iframe.html?id=shell-sidebardockcards--${story}&viewMode=story`
      );
      const card = page.getByRole('region', { name: 'What’s new' });
      await expect(card).toBeVisible();
      await expect(card.getByRole('link')).toHaveAttribute(
        'href',
        '/changelog'
      );
      await expect(card.getByRole('link')).toHaveText('Read update');
      await expect(
        card.getByRole('button', { name: "Dismiss what's new" })
      ).toBeVisible();
      await expect(card.locator('img')).toHaveAttribute(
        'src',
        story === 'whats-new'
          ? /\/images\/changelog\/sidebar-announcement\.webp$/
          : /\/images\/changelog\/pricing-signup-plan-v2\.webp$/
      );
      expect((await card.boundingBox())?.height).toBeGreaterThanOrEqual(156);
      const title = card.getByRole('heading');
      await expect(title).toHaveCSS('-webkit-line-clamp', '2');
      expect(
        await card.evaluate(
          node =>
            node.scrollWidth <= node.clientWidth &&
            Array.from(node.querySelectorAll('a, button')).every(
              control =>
                node.getBoundingClientRect().right >=
                control.getBoundingClientRect().right
            )
        )
      ).toBe(true);
      await testInfo.attach(`whats-new-${story}-${width}.png`, {
        body: await card.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    });
  }
}
