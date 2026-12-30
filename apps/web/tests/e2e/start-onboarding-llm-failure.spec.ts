import type { Page } from '@playwright/test';
import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

/**
 * Onboarding must never be blocked by LLM failure (JOV-3806).
 *
 * Every /api/chat request in this spec carries `x-jovie-e2e-llm-failure: 1`,
 * which the server honors only because the smoke web server runs with
 * `CHAT_LLM_FAILURE_INJECTION=1` (see playwright.config.smoke.ts). The LLM
 * path is skipped entirely; the deterministic script must carry the visitor
 * from the Who are you? step (JOV-17962) through the no-Spotify path to the
 * handle card, with real tool cards and no error UI.
 */

test.use({ storageState: { cookies: [], origins: [] } });

async function injectLlmFailureHeader(page: Page) {
  await page.route('**/api/chat', async route => {
    await route.continue({
      headers: {
        ...route.request().headers(),
        'x-jovie-e2e-llm-failure': '1',
      },
    });
  });
}

test.describe('onboarding chat with the LLM down', () => {
  test.setTimeout(240_000);

  test.beforeEach(async ({ page }) => {
    page.setDefaultNavigationTimeout(180_000);
    await injectLlmFailureHeader(page);
  });

  test('deterministic script carries the visitor past step 1 to the handle', async ({
    page,
  }) => {
    await page.goto('/start', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const step = page.getByTestId('onboarding-who-step');
    await expect(step).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: 'Who are you?' })
    ).toBeEditable();

    // The quiet way out goes to the scripted no-Spotify path, not a 500.
    const firstResponse = page.waitForResponse('**/api/chat');
    await step
      .getByRole('button', { name: 'Not listed? Start from scratch' })
      .click();
    const first = await firstResponse;
    expect(first.status()).toBe(200);
    expect(first.headers()['x-fallback-reason']).toBe('injected');
    expect(first.headers()['x-onboarding-fallback']).toMatch(/^handle:/);
    await expect(page.getByTestId('onboarding-address-step')).toBeVisible();

    // No error UI anywhere.
    await expect(
      page.getByRole('alert').filter({ hasText: 'Message paused' })
    ).toHaveCount(0);
  });
});
