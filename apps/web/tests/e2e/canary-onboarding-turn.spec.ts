/**
 * Anonymous /start canary. Exercise the real first turn and card rendering
 * with a fresh browser session.
 *
 * @canary @nightly @auth-signup-onboarding
 */

import { expect, test } from '@playwright/test';
import { AUTH_SIGNUP_ONBOARDING_SPEC_ROUTES } from './fixtures/canary-auth-signup-onboarding';
import {
  SMOKE_TIMEOUTS,
  smokeNavigate,
  waitForHydration,
} from './utils/smoke-test-utils';

test.use({ storageState: { cookies: [], origins: [] } });

const TURN_RESOLVE_TIMEOUT = 45_000;

test.describe('Anonymous onboarding full turn', () => {
  test('a fresh visitor can pick their artist without a challenge', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);

    const response = await smokeNavigate(
      page,
      AUTH_SIGNUP_ONBOARDING_SPEC_ROUTES.start,
      { timeout: SMOKE_TIMEOUTS.NAVIGATION }
    );
    expect(response?.status() ?? 0, '/start did not return 2xx').toBeLessThan(
      400
    );
    await waitForHydration(page);

    // Interview must be usable before we can answer.
    const nameField = page.getByRole('combobox', { name: 'Who are you?' });
    await expect(nameField, 'name field never became editable').toBeEditable({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });

    await nameField.fill('Tame Impala');
    await expect(page.getByTestId('onboarding-who-match').first()).toBeVisible({
      timeout: TURN_RESOLVE_TIMEOUT,
    });
    const capture = testInfo.outputPath('onboarding-who-matches.png');
    await page.screenshot({ path: capture, animations: 'disabled' });
    await testInfo.attach('onboarding-who-matches', {
      path: capture,
      contentType: 'image/png',
    });
    const [turn] = await Promise.all([
      page.waitForResponse(
        candidate =>
          candidate.request().method() === 'POST' &&
          new URL(candidate.url()).pathname === '/api/chat',
        { timeout: TURN_RESOLVE_TIMEOUT }
      ),
      nameField.press('Enter'),
    ]);

    expect(turn.status()).toBe(200);
    expect(turn.headers()['x-onboarding-engine']).toBe('system1');
    expect(turn.request().postDataJSON()).not.toHaveProperty('turnstileToken');
    await expect(page.getByTestId('chat-message-reply').first()).toBeVisible();
    await expect(page.getByText('One quick check before we send')).toHaveCount(
      0
    );

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);

    // The conversation takes over so the visitor can continue.
    await expect(
      page.getByRole('textbox', { name: /chat message input/i }),
      'composer did not open after the turn'
    ).toBeEditable({ timeout: SMOKE_TIMEOUTS.VISIBILITY });
  });
});
