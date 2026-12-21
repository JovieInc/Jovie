import { expect, type Page } from '@playwright/test';

export const TASK_ROW_FRAME = '[data-testid="task-row-geometry-frame"]';

export async function openTaskRowStory(
  page: Page,
  storyId: string,
  width: number
) {
  await page.setViewportSize({ width, height: 820 });
  await page.goto(`/iframe.html?id=${storyId}&viewMode=story`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByTestId('task-row-geometry-frame')).toBeVisible({
    timeout: 60_000,
  });
}

export function measureTaskRows(page: Page) {
  return page.evaluate(frameSelector => {
    const rows = Array.from(document.querySelectorAll('tbody tr[data-index]'));
    const table = rows[0]?.closest('table');
    return {
      captions: table?.querySelectorAll('caption').length ?? 0,
      tableWidth: table?.getBoundingClientRect().width ?? 0,
      frameWidth: document.querySelector(frameSelector)!.getBoundingClientRect()
        .width,
      rows: rows.map(row => {
        const title = row.querySelector('p')!.getBoundingClientRect();
        const metadata = row
          .querySelector('[data-testid^="task-list-row-meta-"]')!
          .getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        return {
          contentTop: title.top,
          contentBottom: metadata.bottom,
          rowTop: bounds.top,
          rowBottom: bounds.bottom,
        };
      }),
    };
  }, TASK_ROW_FRAME);
}
