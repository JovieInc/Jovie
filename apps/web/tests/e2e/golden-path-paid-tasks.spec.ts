import { expect, test } from '@playwright/test';
import { paidTasksWorkspace } from './helpers/golden-path-paid-checkout';

test('paid Tasks proof targets the visible workspace when the shell retains a hidden copy', async ({
  page,
}) => {
  await page.setContent(`
    <main hidden>
      <section data-testid="tasks-workspace">Retained task</section>
    </main>
    <main>
      <section data-testid="tasks-workspace">Purchased task</section>
    </main>
  `);

  const workspace = paidTasksWorkspace(page);
  await expect(workspace).toBeVisible();
  await expect(workspace.getByText('Purchased task')).toBeVisible();
});
