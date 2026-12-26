import { expect, type Page, test } from '@playwright/test';
import { checkPanelText, checkWindow } from './window-geometry';

export function registerWindowStories(
  openStory: (page: Page, id: string, theme: 'dark') => Promise<unknown>
) {
  for (const width of [1440, 800])
    for (const desktop of [false, true]) {
      test(`shell scroll and title geometry at ${width}px in ${desktop ? 'Electron' : 'web'}`, async ({
        page,
      }, testInfo) => {
        const capture = async (state: string) => {
          await page.mouse.move(width - 2, 400);
          await testInfo.attach(`${state}-${width}.png`, {
            body: await page.screenshot(),
            contentType: 'image/png',
          });
        };
        await page.setViewportSize({
          width,
          height: width === 800 ? 600 : 900,
        });
        if (desktop)
          await page.addInitScript(() => {
            document.addEventListener('DOMContentLoaded', () => {
              document.documentElement.dataset.desktopRuntime = 'electron';
            });
          });
        await openStory(
          page,
          'organisms-appshellframe--window-geometry',
          'dark'
        );
        const panel = page.locator('#main-content');
        const scroll = page.getByTestId('listener-scroll');
        const last = scroll.locator('tbody tr').last();
        for (const pinned of desktop ? [false, true] : [false])
          for (const fullscreen of desktop ? [false, true] : [false]) {
            if (desktop) {
              await checkWindow(page, pinned, fullscreen);
              const forward = (await page
                .getByTestId('electron-nav-forward')
                .boundingBox())!;
              const title = (await panel.getByRole('heading').boundingBox())!;
              expect(title.x - forward.x - forward.width).toBe(14);
              expect(title.y + title.height / 2).toBeCloseTo(30, 0);
            }
            await scroll.evaluate(el => {
              el.scrollTop = el.scrollHeight;
            });
            await expect(last).toBeInViewport({ ratio: 1 });
            const bottom = await panel.evaluate(
              el => el.getBoundingClientRect().bottom
            );
            expect(
              bottom -
                (await last.evaluate(el => el.getBoundingClientRect().bottom))
            ).toBeCloseTo(8, 0);
            await checkPanelText(panel);
            if (desktop && !(fullscreen && pinned)) {
              await capture(
                fullscreen ? 'fullscreen' : pinned ? 'open' : 'hidden'
              );
            }
          }
        if (!desktop) return;
        if (width === 800) {
          await page.getByRole('button', { name: 'Page Actions' }).click();
          await expect(
            page.getByRole('button', { name: 'Export' })
          ).toBeVisible();
          await page.keyboard.press('Escape');
        }
        await page.getByRole('button', { name: 'Show details' }).click();
        const drawer = page.getByRole('complementary', {
          name: 'Listener details',
        });
        const close = page.getByTestId('drawer-header-close');
        await expect(close).toBeVisible();
        await checkWindow(page, false, false);
        const box = (await close.boundingBox())!;
        expect(box.y + box.height / 2).toBeCloseTo(30, 0);
        expect(
          (await drawer.evaluate(el => el.getBoundingClientRect().right)) -
            box.x -
            box.width
        ).toBeCloseTo(17, 0);
        await checkPanelText(drawer);
        await capture('inspector');
        await checkWindow(page, true, false);
        await capture('pinned-inspector');
        const title = panel.getByRole('heading');
        await title.evaluate(el => {
          el.textContent = 'An unusually long collection title '.repeat(8);
        });
        await expect(title).toHaveCSS('text-overflow', 'ellipsis');
        expect(
          await title.evaluate(el => el.scrollWidth > el.clientWidth)
        ).toBe(true);
        const boxTitle = (await title.boundingBox())!;
        const actions = (await page
          .locator('[data-shell-primary-action]')
          .boundingBox())!;
        expect(boxTitle.x + boxTitle.width).toBeLessThan(actions.x);
      });
    }
}
