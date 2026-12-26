import { expect, type Locator, type Page, test } from '@playwright/test';

const STORY =
  '/iframe.html?id=dashboard-opportunity-inbox-survey-scroll--due-survey&viewMode=story';

async function expectReachableAboveNavigation(page: Page, target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  const targetBox = await target.boundingBox();
  const navigationBox = await page
    .getByTestId('app-shell-mobile-bottom-surface')
    .boundingBox();
  if (!targetBox || !navigationBox) throw new Error('Missing survey geometry');
  expect(targetBox.y + targetBox.height).toBeLessThan(navigationBox.y);
  expect(
    await target.evaluate(element => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2
      );
      return hit !== null && element.contains(hit);
    })
  ).toBe(true);
}

for (const viewport of [
  { width: 615, height: 407 },
  { width: 390, height: 844 },
]) {
  test(`Home survey scrolls and submits above navigation at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto(STORY, { waitUntil: 'domcontentloaded' });
    const survey = page.getByTestId('pmf-survey-card');
    await expect(survey).toBeVisible();
    const navigation = page.getByTestId('app-shell-mobile-bottom-surface');
    const navigationBefore = await navigation.boundingBox();
    await page.screenshot({
      path: testInfo.outputPath('survey-before-scroll.png'),
    });

    await page.getByRole('radio', { name: 'Very Disappointed' }).click();
    await survey.hover({ position: { x: 100, y: 100 } });
    await page.mouse.wheel(0, 200);
    const send = page.getByRole('button', { name: 'Send answer' });
    await expectReachableAboveNavigation(page, send);
    expect(await navigation.boundingBox()).toEqual(navigationBefore);
    await page.screenshot({
      path: testInfo.outputPath('survey-after-scroll.png'),
    });
    await send.click({ timeout: 5000 });
    await expect(page.getByText('Thanks for answering')).toBeVisible();
  });
}

test('keyboard can complete the survey in a short viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 615, height: 407 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(STORY, { waitUntil: 'domcontentloaded' });
  const radio = page.getByRole('radio', { name: 'Very Disappointed' });
  await radio.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  const benefit = page.getByLabel(/What is the main benefit you get/);
  await expect(benefit).toBeFocused();
  await benefit.fill('One home for each release');
  await page.keyboard.press('Tab');
  const send = page.getByRole('button', { name: 'Send answer' });
  await expect(send).toBeFocused();
  await expectReachableAboveNavigation(page, send);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Thanks for answering')).toBeVisible();
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 1470, height: 920 },
  { width: 2560, height: 1440 },
]) {
  test(`Home keeps its column and composer in place at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const geometry = async (story: string, testId: string) => {
      await page.goto(
        `/iframe.html?id=dashboard-opportunity-inbox-home-catalog-overview--${story}&viewMode=story`
      );
      const column = page.getByTestId(testId);
      await expect(column).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      return column.evaluate(root =>
        Array.from(root.children, element => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        })
      );
    };
    const skeleton = await geometry('loading', 'home-catalog-loading');
    expect(await geometry('desktop', 'opportunity-inbox-empty-state')).toEqual(
      skeleton
    );
    for (const link of await page
      .getByRole('listitem')
      .getByRole('link')
      .all()) {
      expect((await link.boundingBox())?.height).toBe(40);
    }
  });
}

test('Home profile shares one inset and both panels scroll to their last row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    '/iframe.html?id=dashboard-profilecontactsidebar--home-profile&viewMode=story'
  );
  const summary = page.getByTestId('profile-preview-summary');
  await expect(summary).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const insets = await summary.evaluate(root => {
    const frame = root.getBoundingClientRect();
    return Array.from(root.children, child => {
      const row = child.getBoundingClientRect();
      return [row.left - frame.left, frame.right - row.right];
    });
  });
  expect(insets).toEqual(Array(4).fill([20, 20]));
  const main = page.getByTestId('opportunity-inbox-scroll');
  const cover = main.locator('[data-artwork-frame]').first();
  const dock = main.getByTestId('home-ask-jovie');
  await page.setViewportSize({ width: 1440, height: 390 });
  await expect(cover).toBeInViewport({ ratio: 1 });
  const before = await dock.boundingBox();
  for (const panel of [main, summary]) {
    await panel.evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
  }
  await expect(page.getByTestId('profile-rail-links')).toBeInViewport({
    ratio: 1,
  });
  const last = await main.getByText('Visits to your links').boundingBox();
  const after = await dock.boundingBox();
  const panel = await main.boundingBox();
  if (!last || !after || !panel) throw new Error('Missing Home geometry');
  expect(after).toEqual(before);
  expect(last.y + last.height).toBeLessThanOrEqual(after.y);
  expect(panel.y + panel.height - after.y - after.height).toBe(20);
  await main.evaluate(element => {
    element.scrollTop = 0;
  });
  await expect(cover).toBeInViewport({ ratio: 1 });
});
