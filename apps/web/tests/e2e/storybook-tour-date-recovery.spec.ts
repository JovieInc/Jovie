import { expect, type Locator, type Page, test } from '@playwright/test';

const story = '/iframe.html?id=dashboard-opportunity-inbox-tour-date-recovery';

async function tabTo(page: Page, target: Locator) {
  for (let step = 0; step < 35; step++) {
    if (await target.evaluate(element => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function rejectWithKeyboard(page: Page) {
  const reject = page.getByRole('button', { name: 'Reject Tour Date' });
  await expect(reject).toBeVisible();
  await tabTo(page, reject);
  await page.keyboard.press('Enter');
  const undo = page
    .locator('[data-sonner-toast]')
    .getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeInViewport({ ratio: 1 });
  await tabTo(page, undo);
  await page.keyboard.press('Enter');
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`native Inbox keyboard recovery at ${viewport.width}px`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });
    test('toast Undo restores one row and focus without scrolling', async ({
      page,
    }, testInfo) => {
      await page.goto(`${story}--pending&viewMode=story`);
      await rejectWithKeyboard(page);
      await expect(page.getByTestId('tour-date-row-date-1')).toHaveCount(1);
      await expect(
        page.getByTestId('opportunity-inbox-rejected-tour-dates')
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Confirm Tour Date' })
      ).toBeFocused();
      await expect(
        page.getByTestId('opportunity-inbox-scroll')
      ).toHaveJSProperty('scrollTop', 0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath('restored-focus.png'),
      });
    });
  });
}

test('failed toast Undo permits keyboard retry with long RTL content at 320 CSS px', async ({
  page,
}) => {
  // Match the available CSS width of a 640px window at 200% zoom.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${story}--restore-failure&viewMode=story`);
  await page
    .locator('html')
    .evaluate(element => element.setAttribute('dir', 'rtl'));
  await expect(page.getByText(/أمسية موسيقية/)).toBeVisible();
  await rejectWithKeyboard(page);
  await expect(
    page.getByText('Fixture restore failed', { exact: true })
  ).toBeVisible();
  const rejected = page.getByTestId('opportunity-inbox-rejected-tour-dates');
  await expect(rejected).toBeVisible();
  await tabTo(page, rejected.locator('summary'));
  await page.keyboard.press('Enter');
  const retry = rejected.getByRole('button', { name: 'Undo', exact: true });
  await tabTo(page, retry);
  await expect(retry).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true);
  await page.keyboard.press('Enter');
  await expect(rejected).toHaveCount(0);
  await expect(page.getByTestId('tour-date-row-date-1')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Confirm Tour Date' })
  ).toBeFocused();
});
