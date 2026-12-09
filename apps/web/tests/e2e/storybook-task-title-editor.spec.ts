import { expect, test } from '@playwright/test';

// Mounted source proof for the task title editor: the composer's field is a
// different surface, so this drives the real document editor inside the page.
test('the task title editor grows, shrinks and keeps focus and keys', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 900, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(
    '/iframe.html?id=features-dashboard-tasks-taskspageclient-states--long-content-titles&viewMode=story',
    { waitUntil: 'commit' }
  );

  const row = page
    .getByText('Approve pitch to editorial playlist curators', { exact: false })
    .first();
  await expect(row).toBeVisible({ timeout: 180_000 });
  await row.click();

  const editor = page.getByRole('textbox', { name: 'Task Title' });
  await expect(editor).toBeVisible({ timeout: 30_000 });

  const box = () =>
    editor.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { height: rect.height, width: rect.width };
    });

  await editor.fill('Short title');
  const short = await box();

  await editor.fill(
    'Set up the artist payout account for the anniversary deluxe edition with the unreleased session tapes and the alternate mixes'
  );
  const long = await box();
  expect(long.height).toBeGreaterThan(short.height);
  expect(long.width).toBeCloseTo(short.width, 0);
  await expect(editor).toBeFocused();

  await editor.press('ControlOrMeta+a');
  await editor.press('Backspace');
  const cleared = await box();
  expect(cleared.height).toBeLessThanOrEqual(short.height + 2);
  await expect(editor).toBeFocused();

  await editor.press('Escape');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('');

  await editor.type('First line');
  await editor.press('Enter');
  await editor.type('Second line');
  await expect(editor).toHaveValue(/First line\nSecond line$/);
  await expect(editor).toBeFocused();

  const scrollRegion = page.getByTestId('task-document-scroll-region');
  const overflow = await scrollRegion.evaluate(
    element => element.scrollWidth - element.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
