import { expect, type Locator, type Page } from '@playwright/test';

export const AUTH_EMAIL_METHOD_SELECTOR = '[data-auth-email-method]';
export const AUTH_EMAIL_STEP_SELECTOR = '[data-auth-email-code-step="email"]';

/**
 * Full /signin and /signup pages list email as a third method row that opens
 * its own step (Pen odZZY, JOV-17935); overlays and prefilled links render the
 * field directly. Click the row when it is there; Playwright's click waits for
 * the hydrated, enabled button.
 */
export async function openAuthEmailStep(
  scope: Page | Locator,
  timeout = 30_000
): Promise<void> {
  await scope
    .locator(`${AUTH_EMAIL_METHOD_SELECTOR}, ${AUTH_EMAIL_STEP_SELECTOR}`)
    .first()
    .waitFor({ state: 'visible', timeout });
  const method = scope.locator(AUTH_EMAIL_METHOD_SELECTOR).first();
  if (await method.isVisible()) await method.click({ timeout });
}

/** Opens the email step when it is separate, then requires its controls. */
export async function expectAuthEmailStepReady(scope: Locator) {
  await openAuthEmailStep(scope);
  await expect(
    scope.getByRole('textbox', { name: 'Email', exact: true })
  ).toBeEditable();
  await expect(
    scope.getByRole('button', { name: 'Send sign-in code', exact: true })
  ).toBeEnabled();
  return scope;
}
