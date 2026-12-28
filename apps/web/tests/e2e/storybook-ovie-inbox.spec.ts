import { expect, test } from '@playwright/test';

test('shows seven open cases at 1512px and skips without deciding', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const writes: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/api/')) {
      writes.push(request.url());
    }
  });
  await page.goto(
    '/iframe.html?id=features-admin-hud-ovieinbox--full-queue&viewMode=story'
  );

  await expect(page.getByText('7 open cases')).toBeVisible();
  const queue = page.getByRole('list', { name: 'Open Cases' });
  const cases = queue.getByRole('button');
  await expect(cases).toHaveCount(7);
  // A row is named by its title; its age and a preview line sit beside it.
  await expect(cases.first()).toHaveAccessibleName('Waiting on you');
  await expect(
    cases.first().getByText('Waiting on you', { exact: true })
  ).toBeVisible();
  for (const row of await cases.all()) {
    await expect(row).toBeInViewport({ ratio: 1 });
  }
  const path = info.outputPath('ovie-inbox-1512.png');
  await page.screenshot({ path, animations: 'disabled' });
  await info.attach('ovie-inbox-1512.png', {
    path,
    contentType: 'image/png',
  });

  await cases.last().click();
  const detail = page.getByTestId('ovie-inbox-decision');
  await expect(detail).toContainText('Triage held for issue 6');
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(detail).toContainText('Waiting on you');
  await expect(cases).toHaveCount(7);
  expect(writes).toEqual([]);
});
