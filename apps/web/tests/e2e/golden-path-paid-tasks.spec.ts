import { expect } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { paidTasksWorkspace } from './helpers/golden-path-paid-checkout';
import { test } from './helpers/golden-path-paid-persona';
import { checkoutOrigin } from './helpers/hosted-checkout-emulator';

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

if (checkoutOrigin()) {
  test('a paid subscriber can open Tasks after checkout', async ({
    page,
    paidSessionId,
  }) => {
    expect(paidSessionId).toBeTruthy();
    await page.goto(APP_ROUTES.TASKS);
    await expect(paidTasksWorkspace(page)).toBeVisible();
    await expect(page.getByTestId('tasks-upgrade-interstitial')).toHaveCount(0);
    await page.reload();
    await expect(paidTasksWorkspace(page)).toBeVisible();
  });
}
