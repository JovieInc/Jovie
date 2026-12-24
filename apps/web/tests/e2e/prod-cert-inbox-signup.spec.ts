import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { buildProtectedAuthRedirectUrl } from '@/lib/auth/build-auth-route-url';
import {
  assertExactNavigationUrl,
  recordPlaywrightSensitiveValues,
  requireExactNavigationOrigin,
} from '../helpers/vercel-preview';
import { primeOriginBoundVercelBypass } from './utils/prime-vercel-bypass';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from './utils/prod-cert-steps';
import {
  CODE_FORM_SELECTOR,
  prepareProductionAuthEmailForm,
  verifyProductionSignupOtp,
  waitForProductionOnboardingLanding,
} from './utils/production-auth-interaction';
import {
  newInboxRunEmail,
  resolveInboxOtpConfig,
  waitForInboxOtp,
} from './utils/production-inbox-otp';
import { SMOKE_TIMEOUTS } from './utils/smoke-test-utils';

/**
 * Stranger sign-up through a real inbox (JOV-17790, @production-smoke).
 *
 * smoke-prod-auth.spec.ts reads its code from the verification table, and the
 * product never mails those addresses, so it cannot prove delivery. This walk
 * signs up a fresh address on the canary mailbox and accepts only a code that
 * arrived there by email. There is no database fallback: without the mailbox
 * settings the check is recorded as blocked.
 */
test.use({ storageState: { cookies: [], origins: [] } });

recordCertCapabilities({ 'signup-signin': ['new-user-email-delivery'] });

test('a stranger signs up with a code delivered by email @production-smoke', async ({
  context,
  page,
}, testInfo) => {
  test.setTimeout(210_000);
  const resolved = resolveInboxOtpConfig(process.env);
  if ('missing' in resolved) {
    const summary = `canary inbox is not configured: missing ${resolved.missing.join(', ')}`;
    certStepBlocked(
      'signup-signin',
      'new-user-email-delivery',
      summary,
      'environment'
    );
    test.skip(true, summary);
    return;
  }
  const { config } = resolved;
  const expectedOrigin = requireExactNavigationOrigin(
    testInfo.project.use.baseURL
  );
  const email = newInboxRunEmail(
    config.mailboxBase,
    process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_RUN_ID}a${process.env.GITHUB_RUN_ATTEMPT ?? '1'}r${testInfo.retry}`
      : `local${Date.now().toString(36)}r${testInfo.retry}`
  );
  recordPlaywrightSensitiveValues([email, config.token]);
  await primeOriginBoundVercelBypass(context, expectedOrigin);

  await certStep(
    'signup-signin',
    'new-user-email-delivery',
    async () => {
      await page.goto(
        buildProtectedAuthRedirectUrl(APP_ROUTES.SIGNIN, APP_ROUTES.START),
        {
          waitUntil: 'domcontentloaded',
          timeout: SMOKE_TIMEOUTS.NAVIGATION,
        }
      );
      assertExactNavigationUrl(page.url(), expectedOrigin, 'Signup navigation');
      const { submitButton } = await prepareProductionAuthEmailForm(
        page,
        email
      );
      const requestedAtMs = Date.now();
      await submitButton.click();
      const codeInput = page
        .locator(CODE_FORM_SELECTOR)
        .getByTestId('otp-autofill-input');
      await expect(codeInput).toBeVisible({ timeout: 15_000 });
      const { otp, deliveryMs } = await waitForInboxOtp({
        config,
        email,
        requestedAtMs,
      });
      recordPlaywrightSensitiveValues([otp]);
      await verifyProductionSignupOtp(page, codeInput, otp, expectedOrigin);
      await waitForProductionOnboardingLanding(page, expectedOrigin);
      assertExactNavigationUrl(page.url(), expectedOrigin, 'Signup landing');
      return { deliveryMs, pathname: new URL(page.url()).pathname };
    },
    ({ deliveryMs, pathname }) =>
      `sign-in email reached the canary inbox in ${deliveryMs}ms; the code signed up a new user who landed on ${pathname}`
  );
});
