import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { buildProtectedAuthRedirectUrl } from '@/lib/auth/build-auth-route-url';
import {
  assertExactNavigationUrl,
  requireExactNavigationOrigin,
} from '../helpers/vercel-preview';
import {
  CODE_FORM_SELECTOR,
  prepareProductionAuthEmailForm,
  verifyProductionSignupOtp,
} from './utils/production-auth-interaction';
import {
  assertNewAccount,
  resolveInboxOtpConfig,
  waitForInboxOtp,
} from './utils/production-inbox-otp';
import { SMOKE_TIMEOUTS } from './utils/smoke-test-utils';

/**
 * Email delivery to a new account (JOV-17790). Signs up a leased address on
 * the canary mailbox with a code that arrived there by email. There is no
 * database fallback. Started only by
 * scripts/golden-path-walk/run-inbox-delivery.mjs, which leases the address
 * and reads the result file; it proves nothing about admission, Google
 * sign-in or a release.
 */
const email = process.env.INBOX_PROOF_EMAIL ?? '';
const resultFile = process.env.INBOX_PROOF_RESULT_FILE ?? '';

test('an emailed code signs up a new account', async ({ page }, testInfo) => {
  if (!email || !resultFile) {
    throw new Error('Start this through run-inbox-delivery.mjs.');
  }
  const config = resolveInboxOtpConfig(process.env);
  const expectedOrigin = requireExactNavigationOrigin(
    testInfo.project.use.baseURL
  );

  await page.goto(
    buildProtectedAuthRedirectUrl(APP_ROUTES.SIGNIN, APP_ROUTES.START),
    { waitUntil: 'domcontentloaded', timeout: SMOKE_TIMEOUTS.NAVIGATION }
  );
  assertExactNavigationUrl(page.url(), expectedOrigin, 'Signup navigation');
  const { submitButton } = await prepareProductionAuthEmailForm(page, email);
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
  await verifyProductionSignupOtp(page, codeInput, otp, expectedOrigin);
  // Verified session creation is the boundary. Admission can legitimately
  // route the new user to the waitlist instead of onboarding.
  if (Date.now() - requestedAtMs >= 120_000)
    throw new Error('Signup exceeded its deadline');
  const session = await page.request.get('/api/auth/get-session');
  assertNewAccount(await session.json(), { email, requestedAtMs });
  if (Date.now() - requestedAtMs >= 120_000)
    throw new Error('Session arrived late');
  writeFileSync(resultFile, JSON.stringify({ deliveryMs }), { mode: 0o600 });
});
