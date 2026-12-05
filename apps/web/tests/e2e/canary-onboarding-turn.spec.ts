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
  test('a fresh visitor can send and use the artist picker without a challenge', async ({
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
    const composer = page.getByRole('textbox', {
      name: /chat message input/i,
    });
    await expect(composer, 'composer never became editable').toBeEditable({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });

    await composer.fill('Tame Impala');
    const [turn] = await Promise.all([
      page.waitForResponse(
        candidate =>
          candidate.request().method() === 'POST' &&
          new URL(candidate.url()).pathname === '/api/chat',
        { timeout: TURN_RESOLVE_TIMEOUT }
      ),
      page.getByRole('button', { name: /send message/i }).click(),
    ]);

    expect(turn.status()).toBe(200);
    expect(turn.headers()['x-onboarding-engine']).toBe('system1');
    expect(turn.request().postDataJSON()).not.toHaveProperty('turnstileToken');
    await expect(page.getByTestId('chat-message-reply').first()).toBeVisible();
    await expect(page.getByTestId('onboarding-artist-picker')).toBeVisible({
      timeout: TURN_RESOLVE_TIMEOUT,
    });
    await expect(page.getByText('One quick check before we send')).toHaveCount(
      0
    );

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
    const capture = testInfo.outputPath('onboarding-artist-picker.png');
    await page.screenshot({ path: capture, animations: 'disabled' });
    await testInfo.attach('onboarding-artist-picker', {
      path: capture,
      contentType: 'image/png',
    });

    // Composer recovers so the visitor can continue the interview.
    await expect(
      composer,
      'composer did not recover after the turn'
    ).toBeEditable({ timeout: SMOKE_TIMEOUTS.VISIBILITY });
  });
});
