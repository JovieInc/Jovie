import { type Page, type Route } from '@playwright/test';
import { expect, test } from './setup';
import {
  SMOKE_TIMEOUTS,
  smokeNavigate,
  waitForHydration,
} from './utils/smoke-test-utils';

/**
 * Profile Subscribe Flow E2E Tests
 *
 * Tests the email subscribe flow end-to-end with API mocking via
 * Playwright route interception on the ProfileInlineNotificationsCTA.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NOTIFICATIONS_TRIGGER_SELECTOR = [
  '[data-testid="profile-inline-notifications-trigger"]',
  '[data-testid="profile-home-alerts-row"]',
  '[data-testid="profile-identity-get-updates"]',
].join(', ');
const VISIBLE_EMAIL_STEP_SELECTOR =
  '[data-testid="profile-mobile-notifications-step-email"]:visible';
const VISIBLE_EMAIL_INPUT_SELECTOR =
  '[data-testid="mobile-email-input"]:visible';

async function getActiveNotificationsFlow(page: Page) {
  const visibleFlow = page
    .locator('[data-testid="profile-mobile-notifications-flow"]:visible')
    .first();
  if (await visibleFlow.isVisible().catch(() => false)) {
    return visibleFlow;
  }

  const dialogFlow = page
    .locator('[role="dialog"][data-testid="profile-mobile-notifications-flow"]')
    .first();
  const dialogVisible = await dialogFlow
    .waitFor({ state: 'visible', timeout: SMOKE_TIMEOUTS.QUICK })
    .then(() => true)
    .catch(() => false);

  if (dialogVisible) {
    return dialogFlow;
  }

  return visibleFlow;
}

async function interceptAnalytics(page: Page) {
  await page.route('**/api/profile/view', (r: Route) =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', (r: Route) =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', (r: Route) =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/px', (r: Route) =>
    r.fulfill({ status: 204, body: '' })
  );
}

/**
 * Navigate to the test profile, set mobile viewport, and wait for hydration.
 * Returns `false` if the notifications CTA is not present (caller should skip).
 */
async function setupProfilePage(page: Page) {
  await interceptAnalytics(page);
  await page.setViewportSize({ width: 375, height: 812 });

  const response = await smokeNavigate(page, `/ivolindqvist?mode=subscribe`, {
    timeout: 120_000,
  });
  expect(response?.status() ?? 0).toBeLessThan(500);

  await waitForHydration(page);

  await page
    .locator(
      [VISIBLE_EMAIL_STEP_SELECTOR, NOTIFICATIONS_TRIGGER_SELECTOR].join(', ')
    )
    .first()
    .waitFor({ state: 'visible', timeout: SMOKE_TIMEOUTS.VISIBILITY });
}

/**
 * Open the full-screen notifications flow and wait for the email step.
 */
async function clickTurnOnNotifications(page: Page) {
  const emailStep = page.locator(VISIBLE_EMAIL_STEP_SELECTOR).first();
  const emailVisible = await emailStep
    .waitFor({ state: 'visible', timeout: SMOKE_TIMEOUTS.QUICK })
    .then(() => true)
    .catch(() => false);

  if (!emailVisible) {
    const btn = page.locator(NOTIFICATIONS_TRIGGER_SELECTOR).first();
    await btn.waitFor({ state: 'visible', timeout: SMOKE_TIMEOUTS.VISIBILITY });
    await btn.click();
    await emailStep.waitFor({
      state: 'visible',
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });
  }

  const flow = await getActiveNotificationsFlow(page);
  await flow.locator(VISIBLE_EMAIL_INPUT_SELECTOR).first().waitFor({
    state: 'visible',
    timeout: SMOKE_TIMEOUTS.VISIBILITY,
  });
}

/**
 * Type an email and submit the email step.
 */
async function submitEmail(
  page: Page,
  email: string,
  options: { readonly waitForSubscribe?: boolean } = {}
) {
  const flow = await getActiveNotificationsFlow(page);
  const emailStep = flow
    .locator('[data-testid="profile-mobile-notifications-step-email"]')
    .first();
  await emailStep.waitFor({
    state: 'visible',
    timeout: SMOKE_TIMEOUTS.VISIBILITY,
  });
  const input = flow.locator('[data-testid="mobile-email-input"]').first();
  await input.fill(email);

  const submitBtn = emailStep.getByRole('button', { name: /^Get Alerts$/i });
  await expect(submitBtn).toBeEnabled();

  if (options.waitForSubscribe) {
    await Promise.all([
      page.waitForResponse(
        response =>
          response.url().includes('/api/notifications/subscribe') &&
          response.request().method() === 'POST',
        { timeout: SMOKE_TIMEOUTS.VISIBILITY }
      ),
      submitBtn.click(),
    ]);
    return;
  }

  await submitBtn.click();
}

test.describe('Profile Subscribe Flow @smoke', () => {
  test('one email, no extra steps, and no confirmation before the tap', async ({
    page,
  }) => {
    let confirms = 0;
    await page.route('**/api/notifications/subscribe', route =>
      route.fulfill({
        json: {
          success: true,
          pendingConfirmation: true,
          emailDispatched: true,
        },
      })
    );
    await page.route('**/api/notifications/confirm', route => {
      confirms++;
      return route.fulfill({
        json: { state: 'confirmed', email: 'nora@example.com', canShare: true },
      });
    });
    await setupProfilePage(page);
    await clickTurnOnNotifications(page);
    await submitEmail(page, 'nora@example.com', { waitForSubscribe: true });
    const flow = await getActiveNotificationsFlow(page);
    await expect(flow.getByText('Check your email')).toBeVisible();
    await expect(flow.locator('input')).toHaveCount(0);
    await page.goto('/ivolindqvist#confirm-updates=fixture');
    const turnOn = page.getByRole('button', { name: 'Turn On Alerts' });
    await expect(turnOn).toBeVisible();
    expect(confirms).toBe(0);
    await turnOn.click();
    await expect(page.getByText('Alerts are on')).toBeVisible();
    expect(confirms).toBe(1);
    await page.getByRole('button', { name: 'No, Keep It Private' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test('invalid email shows validation error', async ({ page }) => {
    await setupProfilePage(page);
    await clickTurnOnNotifications(page);
    await submitEmail(page, 'notanemail');
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  });
});
