import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

test.use({ colorScheme: 'dark' });

for (const width of [1440, 1024, 390]) {
  test(`What's New is one quiet line on the sidebar at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      '/iframe.html?id=shell-sidebardockcards--long-content-whats-new&viewMode=story'
    );
    const card = page.getByRole('region', { name: "What's New" });
    await expect(card).toBeVisible();
    await expect(card.getByRole('link')).toHaveAttribute('href', '/changelog');
    const box = await card.boundingBox();
    expect(box?.height).toBe(32);
    const paint = await card.evaluate(node => {
      const style = getComputedStyle(node);
      const text = node.querySelector<HTMLElement>('[data-dock-card-text]');
      return {
        background: style.backgroundColor,
        image: style.backgroundImage,
        border: style.borderTopWidth,
        fits: Array.from(
          node.querySelectorAll('a, button'),
          control =>
            control.getBoundingClientRect().right <=
            node.getBoundingClientRect().right + 0.5
        ).every(Boolean),
        oneLine: text ? text.scrollHeight <= text.clientHeight + 1 : false,
      };
    });
    expect(paint).toEqual({
      background: 'rgba(0, 0, 0, 0)',
      image: 'none',
      border: '0px',
      fits: true,
      oneLine: true,
    });
  });
}
