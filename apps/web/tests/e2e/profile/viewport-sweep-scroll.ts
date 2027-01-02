import { expect, test } from '@playwright/test';
import { settleViewport } from '../utils/viewport-sweep-audit';
import { openProfile, shot } from '../utils/viewport-sweep-harness';

export function checkProfileScroll(url: string) {
  test('desktop profile keeps Home tab order and keyboard scrolling', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openProfile(page, `${url}&artist=demo&releases=forty`, 1440);
    await page.setViewportSize({ width: 1440, height: 560 });
    await settleViewport(page);
    const scroll = page.getByTestId('profile-desktop-content-scroll');
    const position = () => scroll.evaluate(node => node.scrollTop);
    const artist = page
      .getByTestId('profile-desktop-caption')
      .getByRole('link')
      .first();
    await page.getByRole('button', { name: 'Menu', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(artist).toBeFocused();
    await expect(scroll).toHaveAttribute('tabindex', '-1');
    for (const mode of ['Home', 'Music']) {
      if (mode === 'Music') {
        await page.getByRole('button', { name: 'Music', exact: true }).click();
        await expect(scroll).toHaveAttribute('tabindex', '0');
        await scroll.focus();
      }
      for (const key of ['PageDown', 'Space', 'End']) {
        await page.keyboard.press('Home');
        await expect.poll(position).toBe(0);
        await page.keyboard.press(key);
        await expect.poll(position).toBeGreaterThan(0);
        if (key === 'End') {
          await expect
            .poll(() =>
              scroll.evaluate(
                node => node.scrollHeight - node.clientHeight - node.scrollTop
              )
            )
            .toBeLessThanOrEqual(1);
        }
      }
    }
  });

  for (const width of [390, 500, 768, 1024, 1440]) {
    test(`public profile fills ${width}px with one edge-to-edge scroller`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await openProfile(page, `${url}&artist=demo&releases=forty`, width);
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await settleViewport(page);
      await shot(page, width, 'ivo-page');
      await page.setViewportSize({ width, height: 560 });
      await settleViewport(page);
      const surface = page.getByTestId(
        width >= 1180 ? 'profile-desktop-surface' : 'profile-compact-surface'
      );
      await expect(surface).toBeVisible();
      const geometry = await surface.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const root = document.documentElement;
        const nested = Array.from(document.body.querySelectorAll('*')).filter(
          node =>
            node.clientHeight > 0 &&
            node.scrollHeight > node.clientHeight + 1 &&
            ['auto', 'scroll'].includes(getComputedStyle(node).overflowY)
        );
        return {
          left: Math.round(rect.left),
          right: Math.round(rect.right - root.clientWidth),
          overflow: root.scrollWidth - root.clientWidth,
          scrollers: nested.map(node => {
            const box = node.getBoundingClientRect();
            return [
              Math.round(box.left),
              Math.round(box.right - root.clientWidth),
            ];
          }),
          documentOverflow: root.scrollHeight - root.clientHeight,
        };
      });
      expect(geometry).toEqual({
        left: 0,
        right: 0,
        overflow: 0,
        scrollers: [[0, 0]],
        documentOverflow: 0,
      });
      const scroll = page.getByTestId(
        width >= 1180
          ? 'profile-desktop-content-scroll'
          : 'profile-content-scroll'
      );
      const position = () => scroll.evaluate(node => node.scrollTop);
      await page.mouse.move(width / 2, 400);
      await page.mouse.wheel(0, 400);
      await expect.poll(position).toBeGreaterThan(0);
      await scroll.focus();
      await page.keyboard.press('Home');
      await expect.poll(position).toBe(0);
      await page.keyboard.press('PageDown');
      await expect.poll(position).toBeGreaterThan(0);
    });
  }
}
