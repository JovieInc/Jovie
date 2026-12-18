import { expect, type Page, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellStory,
} from './utils/shell-navigation';

configureShellNavigation();

test.use({ viewport: { width: 393, height: 852 }, hasTouch: true });

type Point = readonly [x: number, y: number];

async function swipe(page: Page, start: Point, ...moves: Point[]) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start[0], y: start[1] }],
    });
    for (const [x, y] of moves) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y }],
      });
    }
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await session.detach();
  }
}

test('opens and dismisses both mobile panes from the shared shell', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=organisms-authshell--mobile-three-screen&viewMode=story'
  );
  await waitForShellStory(page);
  const main = page.locator('#main-content');
  const left = page.locator('#shell-left-rail');
  const right = page.getByRole('dialog', { name: 'Context', exact: true });
  const capture = async (name: string) => {
    const path = testInfo.outputPath(`${name}.png`);
    await page.screenshot({ path, animations: 'disabled' });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  };

  await expect(main).toBeVisible();
  await expect(left).toBeHidden();
  await expect(right).toBeHidden();
  await capture('mobile-main');
  const mainBounds = await main.boundingBox();
  const scroller = page.getByTestId('release-scroller');
  const scrollBounds = await scroller.boundingBox();
  if (!scrollBounds) throw new Error('Missing release scroller');
  const scrollY = scrollBounds.y + scrollBounds.height / 2;
  await swipe(page, [260, scrollY], [200, scrollY], [100, scrollY]);
  await expect
    .poll(() => scroller.evaluate(element => element.scrollLeft))
    .toBeGreaterThan(0);
  await expect(right).toBeHidden();

  await swipe(page, [160, 350], [205, 354], [280, 356]);
  await expect(left).toBeVisible();
  await expect(right).toBeHidden();
  await capture('mobile-sidebar');
  await swipe(page, [180, 350], [130, 350], [65, 349]);
  await expect(left).toBeHidden();

  await swipe(page, [230, 350], [180, 350], [100, 352]);
  await expect(right).toBeVisible();
  await capture('mobile-right-rail');
  await swipe(page, [160, 350], [220, 350], [280, 352]);
  await expect(right).toBeHidden();
  await expect(left).toBeHidden();
  await expect(main).toBeVisible();
  expect(await main.boundingBox()).toEqual(mainBounds);

  await swipe(page, [170, 350], [172, 420], [275, 450]);
  await expect(left).toBeHidden();
  await expect(right).toBeHidden();
});
