import { expect, test } from '@playwright/test';
import { signInUser } from '../../helpers/auth';
import {
  resetOnboarding,
  setOnboardingComplete,
} from '../../helpers/onboarding-toggle';
import { setWaitlistState } from '../../helpers/waitlist-toggle';
import {
  assertNoCriticalErrors,
  SMOKE_TIMEOUTS,
  setupPageMonitoring,
  smokeNavigate,
} from '../utils/smoke-test-utils';

/**
 * Auth Flow Tests - Nightly
 *
 * Comprehensive authentication flow tests using the Better Auth test bypass
 * and database access. Too slow and complex for smoke tests.
 *
 * @nightly
 */
test.describe('Auth flows @nightly', () => {
  test('signed-in funnel routes deterministically via waitlist + onboarding', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);

    const { getContext, cleanup } = setupPageMonitoring(page);

    try {
      await signInUser(page);

      // Case 1: waitlist not claimed -> /waitlist
      await setWaitlistState(page, 'new');
      await resetOnboarding(page);

      await smokeNavigate(page, '/app/dashboard');
      await expect(page).toHaveURL(/\/waitlist/, {
        timeout: SMOKE_TIMEOUTS.NAVIGATION,
      });

      // Case 2: waitlist claimed but onboarding reset -> /onboarding
      await setWaitlistState(page, 'claimed');
      await resetOnboarding(page);

      await smokeNavigate(page, '/app/dashboard');
      await expect(page).toHaveURL(/\/onboarding/, {
        timeout: SMOKE_TIMEOUTS.NAVIGATION,
      });

      // Case 3: waitlist claimed + onboarding complete -> /app/dashboard
      await setWaitlistState(page, 'claimed');
      await setOnboardingComplete(page);

      await smokeNavigate(page, '/app/dashboard');
      await expect(page).toHaveURL(/\/app\/dashboard/, {
        timeout: SMOKE_TIMEOUTS.NAVIGATION,
      });

      const context = getContext();
      await assertNoCriticalErrors(context, testInfo);
    } finally {
      cleanup();
    }
  });
});
