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
