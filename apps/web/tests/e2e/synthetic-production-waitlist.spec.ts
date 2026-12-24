import { expect, test } from '@playwright/test';
import {
  buildProductionWaitlistCanaryEmail,
  hashProductionWaitlistCanaryEmail,
  PRODUCTION_WAITLIST_CANARY_RUN_HEADER,
  parseProductionWaitlistCanaryRunId,
  productionWaitlistDurableReceiptSchema,
  productionWaitlistPreflightReceiptSchema,
} from '@/lib/canaries/production-waitlist';
import { PRODUCTION_WAITLIST_CANARY_STORAGE_KEY } from '@/lib/canaries/production-waitlist-client';
import { openAuthEmailStep } from '../helpers/auth-email-step';
import {
  syntheticOtpUnavailableReason,
  waitForProductionSignupOtp,
} from './utils/production-signup-canary';

test.use({ storageState: { cookies: [], origins: [] } });

const PREFLIGHT_ENV = [
  'BASE_URL',
  'E2E_ENVIRONMENT',
  'E2E_PROD_SIGNUP_EMAIL_BASE',
  'PLAYWRIGHT_TEST_BASE_URL',
  'PRODUCTION_WAITLIST_CANARY_READ_TOKEN',
] as const;

const OTP_ENV = [
  'E2E_PROD_MAILBOX_PROVIDER',
  'E2E_PROD_OTP_CHECK_ORIGIN',
  'E2E_PROD_OTP_CHECK_TOKEN',
  'E2E_PROD_OTP_CHECK_URL',
  'SYNTHETIC_RUN_ID',
] as const;

function assertProductionTarget(env: NodeJS.ProcessEnv): void {
  if (env.E2E_ENVIRONMENT !== 'production') {
    throw new Error('E2E_ENVIRONMENT must be production');
  }
  for (const key of ['BASE_URL', 'PLAYWRIGHT_TEST_BASE_URL'] as const) {
    if (new URL(env[key]!).href !== 'https://jov.ie/') {
      throw new Error(`${key} must target exactly https://jov.ie`);
    }
  }
  if ((env.PRODUCTION_WAITLIST_CANARY_READ_TOKEN?.length ?? 0) < 32) {
    throw new Error('Canary read token must be at least 32 characters');
  }
  buildProductionWaitlistCanaryEmail(env.E2E_PROD_SIGNUP_EMAIL_BASE!);
}

function validatePreflightConfig(env: NodeJS.ProcessEnv): void {
  const missing = PREFLIGHT_ENV.filter(key => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Production waitlist preflight missing: ${missing.join(', ')}`
    );
  }
  assertProductionTarget(env);
}

function validateOtpConfig(env: NodeJS.ProcessEnv): void {
  const missing = [...PREFLIGHT_ENV, ...OTP_ENV].filter(
    key => !env[key]?.trim()
  );
  if (missing.length > 0) {
    throw new Error(
      `Production waitlist canary missing: ${missing.join(', ')}`
    );
  }
  assertProductionTarget(env);
  if (env.E2E_PROD_MAILBOX_PROVIDER !== 'cloudflare-email-routing') {
    throw new Error(
      'Production waitlist canary requires Cloudflare Email Routing'
    );
  }
  const otpOrigin = new URL(env.E2E_PROD_OTP_CHECK_ORIGIN!);
  const otpUrl = new URL(env.E2E_PROD_OTP_CHECK_URL!);
  if (
    otpOrigin.protocol !== 'https:' ||
    otpOrigin.href !== `${otpOrigin.origin}/` ||
    otpUrl.origin !== otpOrigin.origin ||
    otpUrl.username ||
    otpUrl.password ||
    otpUrl.hash
  ) {
    throw new Error('OTP endpoint must use the configured exact HTTPS origin');
  }
  parseProductionWaitlistCanaryRunId(env.SYNTHETIC_RUN_ID);
}

async function readReceipt(env: NodeJS.ProcessEnv, url: URL) {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${env.PRODUCTION_WAITLIST_CANARY_READ_TOKEN}`,
      'Cache-Control': 'no-cache',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Canary receipt read failed (${response.status})`);
  }
  return response.json();
}

test.describe('Synthetic Monitoring - production waitlist', () => {
  test.beforeEach(() => {
    test.skip(
      process.env.E2E_SYNTHETIC_MODE !== 'true' ||
        process.env.E2E_PROD_WAITLIST_CANARY_ENABLED !== 'true',
      'Production waitlist canary requires both explicit synthetic gates.'
    );
  });

  test('reads the production waitlist preflight receipt', async () => {
    validatePreflightConfig(process.env);
    const email = buildProductionWaitlistCanaryEmail(
      process.env.E2E_PROD_SIGNUP_EMAIL_BASE!
    );
    const preflight = productionWaitlistPreflightReceiptSchema.parse(
      await readReceipt(
        process.env,
        new URL('/api/canary/waitlist/receipt?mode=preflight', 'https://jov.ie')
      )
    );
    expect(preflight.emailSha256).toBe(
      hashProductionWaitlistCanaryEmail(email)
    );
  });

  test('retains identity and proves waitlist suppression', async ({ page }) => {
    const otpSkipReason = syntheticOtpUnavailableReason(process.env);
    test.skip(otpSkipReason !== null, otpSkipReason ?? '');
    validateOtpConfig(process.env);
    const runId = parseProductionWaitlistCanaryRunId(
      process.env.SYNTHETIC_RUN_ID
    )!;
    const email = buildProductionWaitlistCanaryEmail(
      process.env.E2E_PROD_SIGNUP_EMAIL_BASE!
    );
    const emailSha256 = hashProductionWaitlistCanaryEmail(email);
    const startedAt = new Date();
    const preflightUrl = new URL(
      '/api/canary/waitlist/receipt?mode=preflight',
      'https://jov.ie'
    );
    const preflight = productionWaitlistPreflightReceiptSchema.parse(
      await readReceipt(process.env, preflightUrl)
    );
    expect(preflight.emailSha256).toBe(emailSha256);

    await page.goto('/signin', { waitUntil: 'domcontentloaded' });
    await openAuthEmailStep(page);
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send sign-in code' }).click();
    await expect(
      page.locator('[data-auth-email-code-step="code"]')
    ).toBeVisible();
    const otp = await waitForProductionSignupOtp({
      email,
      env: process.env,
      startedAtMs: startedAt.getTime(),
    });
    await page.getByLabel('Digit 1 of 6').pressSequentially(otp);
    await page.waitForURL(url => !/^\/sign(?:in|up)$/.test(url.pathname));

    const intake = await page.evaluate(
      async ({ header, currentRunId }) => {
        const response = await fetch('/api/waitlist', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [header]: currentRunId,
          },
          body: JSON.stringify({
            primaryGoal: null,
            primarySocialUrl:
              'https://example.com/jovie-production-waitlist-canary',
            spotifyUrl: null,
            spotifyArtistName: null,
            heardAbout: 'production_waitlist_canary',
            selectedPlan: 'free',
          }),
        });
        return { status: response.status, body: await response.json() };
      },
      { header: PRODUCTION_WAITLIST_CANARY_RUN_HEADER, currentRunId: runId }
    );
    expect(intake.status).toBe(200);
    expect(intake.body.entryId).toMatch(/^[0-9a-f-]{36}$/i);

    await page.evaluate(
      ({ key, value }) => sessionStorage.setItem(key, value),
      { key: PRODUCTION_WAITLIST_CANARY_STORAGE_KEY, value: runId }
    );
    const analytics = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/canary/waitlist/receipt'
    );
    await page.goto('/waitlist', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { level: 1, name: "You're on the list" })
    ).toBeVisible();
    expect((await analytics).status()).toBe(200);

    const durableUrl = new URL(preflightUrl);
    durableUrl.search = '';
    durableUrl.searchParams.set('run_id', runId);
    durableUrl.searchParams.set('entry_id', intake.body.entryId);
    const durable = productionWaitlistDurableReceiptSchema.parse(
      await readReceipt(process.env, durableUrl)
    );
    expect(durable.runId).toBe(runId);
    expect(durable.emailSha256).toBe(emailSha256);
    expect(durable.entryId).toBe(intake.body.entryId);
    expect(durable.assertions.communications.emailJobCount).toBe(0);
  });
});
