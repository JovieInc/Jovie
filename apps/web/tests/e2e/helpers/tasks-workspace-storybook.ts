import { expect, type Page, test } from '@playwright/test';

const story =
  '/iframe.html?id=features-dashboard-tasks-taskspageclient--default&viewMode=story';
const title = 'Prepare artwork proof';

async function openWorkspace(page: Page, preferredMode: 'board' | 'list') {
  await page.route(
    url => !['localhost', '127.0.0.1'].includes(url.hostname),
    route => route.abort()
  );
  await page.route(
    '**/.storybook/dashboard-workspace-actions-mock.ts*',
    route =>
      route.fulfill({
        contentType: 'application/javascript',
        body: `
        const task = {
          id:'artwork-proof', taskNumber:1, creatorProfileId:'story-profile',
          title:${JSON.stringify(title)}, status:'todo', priority:'none',
          assigneeKind:'human', agentStatus:'idle', position:1,
          createdAt:new Date('2026-12-01'), updatedAt:new Date('2026-12-01')
        };
        const other = {...task, id:'check-master', taskNumber:2, title:'Check master', position:2};
        const unavailable = () => { throw new Error('Not part of this fixture'); };
        export const bulkUpdateTasks = unavailable, createTask = unavailable,
          deleteTask = unavailable, moveTask = unavailable, updateTask = unavailable;
        export const getTask = async () => task;
        export const getTaskStats = async () => ({todo:2, activeTodoCount:2});
        export const getTasks = async () => ({tasks:[other, task], nextCursor:null});
        export const getTaskBoard = async () => ({
          totalCount:2, columns:[{status:'todo', tasks:[other, task], totalCount:2, nextCursor:null}]
        });
      `,
      })
  );
  await page.addInitScript(mode => {
    localStorage.setItem('jovie-theme-storybook', 'dark');
    localStorage.setItem('jovie-dashboard-tasks-view-mode', mode);
  }, preferredMode);
  await page.goto(story);
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
}

export function registerTasksWorkspaceChecks() {
  test.describe('responsive Tasks workspace', () => {
    test.use({ colorScheme: 'dark' });

    test('compact Tasks detail moves focus in and returns it to the exact opener on Escape and Back', async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openWorkspace(page, 'list');
      const row = page
        .getByTestId('mobile-task-row')
        .filter({ hasText: title });
      const back = page.getByRole('button', { name: 'Back To Task List' });
      await expect(row).toBeVisible({ timeout: 60_000 });
      await row.press('Enter');
      await expect(back).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('390-detail.png') });
      await page.keyboard.press('Escape');
      await expect(back).toBeHidden();
      await expect(row).toBeFocused();
      await page.screenshot({
        path: testInfo.outputPath('390-after-escape.png'),
      });
      await page.keyboard.press('Enter');
      await expect(back).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(back).toBeHidden();
      await expect(row).toBeFocused();
    });

    test('Board preference survives compact List and selects the rendered Board when wide again', async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openWorkspace(page, 'board');
      const display = page.getByRole('button', { name: 'Display Options' });
      const list = page.getByTestId('mobile-task-list');
      const board = page.getByTestId('tasks-board');
      await expect(list.getByText(title)).toBeVisible();
      await expect(display).toHaveCount(0);
      await expect(board).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath('390-list.png') });

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(board.getByText(title)).toBeVisible();
      await expect(list).toHaveCount(0);
      await display.click();
      await expect(
        page.getByRole('button', { name: 'Board View' })
      ).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: testInfo.outputPath('1440-board.png') });
      await page.getByRole('button', { name: 'List View' }).click();
      await expect(
        page.getByRole('button', { name: 'List View' })
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(board).toHaveCount(0);
      await expect(
        page.getByTestId('task-list-pane').getByText(title)
      ).toBeVisible();
      await page.keyboard.press('Escape');
      const row = page.getByRole('row').filter({ hasText: title });
      await row.press('Enter');
      const detail = page.getByRole('textbox', { name: 'Task Title' });
      await expect(detail).toHaveValue(title);
      await page.screenshot({ path: testInfo.outputPath('1440-detail.png') });
      await page.keyboard.press('Escape');
      await expect(detail).toHaveCount(0);
      await expect(row).toBeFocused();
      await page.screenshot({
        path: testInfo.outputPath('1440-after-escape.png'),
      });
    });
  });
}
