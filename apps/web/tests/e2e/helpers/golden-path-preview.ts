import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { neon } from '@neondatabase/serverless';
import { expect, type Page } from '@playwright/test';
import {
  evaluateStagingDbHostGuard,
  type GuardEnv,
} from '@/lib/startup/db-host-guard';
import {
  mintPassageToken,
  PASSAGE_TOKEN_HEADER,
} from '@/lib/synthetic/passage-token';
import {
  newProdcertUserEmail,
  PRODCERT_NEW_USER_EMAIL_PATTERN,
} from '@/lib/synthetic/prodcert-identities';
import {
  isProductionCanaryOtpEmail,
  waitForProductionAuthOtp,
} from '@/lib/synthetic/production-auth-otp';
import { normalizeEmail } from '@/lib/utils/email';
import {
  type BetterAuthEmailOtpOptions,
  type BetterAuthEmailOtpPreparation,
  prepareBetterAuthEmailOtp,
} from '../../helpers/auth';
import {
  assertExactNavigationUrl,
  isSafePreviewBaseUrl,
  primeVercelBypassCookie,
  recordPlaywrightSensitiveValues,
  requireExactNavigationOrigin,
} from '../../helpers/vercel-preview';
import { checkoutOrigin, localOrigin } from './hosted-checkout-emulator';

export function isPreviewCertification(env: GuardEnv = process.env): boolean {
  return env.GOLDEN_PATH_PREVIEW_CERTIFICATION === '1';
}

/** The workflow verifies the deployment; every mutable test entry rechecks custody. */
function requirePreviewEnvironment(env: GuardEnv = process.env): string {
  const origin = requireExactNavigationOrigin(env.BASE_URL);
  if (
    !isPreviewCertification(env) ||
    !isSafePreviewBaseUrl(origin) ||
    new URL(origin).hostname.includes('-git-') ||
    env.PLAYWRIGHT_TEST_BASE_URL !== origin ||
    env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN !== origin ||
    env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    !/^[0-9a-f]{40}$/u.test(env.EXPECTED_COMMIT_SHA ?? '')
  ) {
    throw new Error(
      'Golden Path requires an exact isolated Preview deployment.'
    );
  }
  const isolation = evaluateStagingDbHostGuard({
    env: { ...env, JOVIE_ENV: 'staging' },
  });
  if (!isolation.active || !isolation.checked || !isolation.ok) {
    throw new Error('Golden Path Preview database isolation is unverified.');
  }
  return origin;
}

/** Call before selecting an artist or writing any run-owned fixture. */
export function assertPreviewCertificationReady(): string {
  return requirePreviewEnvironment();
}

type InvitationQuery = (
  query: string,
  params: unknown[]
) => Promise<readonly Record<string, unknown>[]>;

export interface PreviewGoldenPathInvitation {
  readonly id: string;
  readonly email: string;
  readonly tokenHash: string;
}

function requireFreshCanaryEmail(email: string): string {
  const normalized = normalizeEmail(email);
  if (!PRODCERT_NEW_USER_EMAIL_PATTERN.test(normalized)) {
    throw new Error(
      'Golden Path Preview invitation requires a fresh canary identity.'
    );
  }
  return normalized;
}

/** Issue one ordinary invitation without changing the deployed signup policy. */
export async function issuePreviewGoldenPathInvitation(
  query: InvitationQuery,
  email: string
): Promise<PreviewGoldenPathInvitation> {
  requirePreviewEnvironment();
  const normalized = requireFreshCanaryEmail(email);
  const tokenHash = createHash('sha256').update(randomBytes(32)).digest('hex');
  // Same default UUID, canonical-email unique index and invitation fields as
  // issueGoldenPathInvitation. A collision is an error; never update an old row.
  const [entry] = await query(
    `INSERT INTO waitlist_entries
       (email, email_normalized, canonical, status, source, invite_token_hash,
        invite_token_expires_at)
     VALUES ($1, $1, true, 'invited', 'golden_path_preview_invitation', $2,
             CURRENT_TIMESTAMP + INTERVAL '1 hour')
     RETURNING id`,
    [normalized, tokenHash]
  );
  if (typeof entry?.id !== 'string' || !entry.id) {
    throw new Error('Golden Path Preview invitation was not persisted.');
  }
  return { id: entry.id, email: normalized, tokenHash };
}

/** Remove only receipt-bound invitations created by this run, after its claim teardown. */
export async function cleanupPreviewGoldenPathInvitations(
  query: InvitationQuery,
  invitations: readonly PreviewGoldenPathInvitation[]
): Promise<void> {
  if (invitations.length === 0) return;
  requirePreviewEnvironment();
  for (const invitation of invitations) {
    const email = requireFreshCanaryEmail(invitation.email);
    await query(
      `WITH removed AS (
         DELETE FROM waitlist_entries
         WHERE id = $1 AND email_normalized = $2
           AND source = 'golden_path_preview_invitation'
           AND invite_token_hash = $3
         RETURNING id
       ), cleared_users AS (
         UPDATE users SET waitlist_entry_id = NULL
         WHERE waitlist_entry_id IN (SELECT id FROM removed)
           AND LOWER(BTRIM(email)) = $2
         RETURNING id
       ) SELECT id FROM removed`,
      [invitation.id, email, invitation.tokenHash]
    );
  }
}

/** Fresh, owned identities preserve the existing canary/OTP allowlist. */
export function freshGoldenPathEmail(seed: string = randomUUID()): string {
  const canaryEmail = newProdcertUserEmail(seed);
  const email = isPreviewCertification()
    ? canaryEmail
    : `gp-${seed
        .toLowerCase()
        .replace(/[^a-z0-9]/gu, '')
        .slice(0, 24)}+e2e@test.jovie.com`;
  recordPlaywrightSensitiveValues([email]);
  return email;
}

/** Admit this fresh browser to the protected deployment before its first page. */
export async function preparePreviewLanding(page: Page): Promise<void> {
  if (!isPreviewCertification()) return;
  await primeVercelBypassCookie(page, requirePreviewEnvironment());
}

/**
 * Authorize only this run's anonymous first touch with the existing single-use
 * passage. Cloudflare's Preview widget still supplies the real test-mode token;
 * auth, the server's passage budget and all other abuse gates stay unchanged.
 */
export async function preparePreviewOnboarding(page: Page): Promise<void> {
  if (!isPreviewCertification()) return;
  const origin = requirePreviewEnvironment();
  const passageKey = process.env.SYNTHETIC_PASSAGE_KEY ?? '';
  if (
    !/^[A-Za-z0-9_-]+$/u.test(passageKey) ||
    Buffer.from(passageKey, 'base64url').length !== 32
  ) {
    throw new Error('Golden Path Preview requires SYNTHETIC_PASSAGE_KEY.');
  }
  const run = `golden-path-${process.env.GITHUB_RUN_ID ?? randomUUID()}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`;
  const token = mintPassageToken(Buffer.from(passageKey, 'base64url'), {
    sub: freshGoldenPathEmail(),
    scp: 'onboarding_chat',
    run: run.slice(0, 64),
    ttlSeconds: 300,
  });
  recordPlaywrightSensitiveValues([token]);
  await primeVercelBypassCookie(page, origin);
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin !== origin ||
      !(
        url.pathname === '/start' ||
        (url.pathname === '/api/chat' && request.method() === 'POST')
      )
    ) {
      await route.fallback();
      return;
    }
    await route.fallback({
      headers: {
        ...request.headers(),
        [PASSAGE_TOKEN_HEADER]: token,
        'x-synthetic-monitoring': 'prod-cert',
      },
    });
  });
}

/** Match the exact addressee and request, including a returning sign-in. */
async function readLocalOtp({
  email,
  startedAtMs,
  timeoutMs,
}: Parameters<NonNullable<BetterAuthEmailOtpOptions['resolveOtp']>>[0]) {
  const origin = localOrigin(process.env.RESEND_BASE_URL);
  if (!process.env.RESEND_API_KEY?.startsWith('re_emulate_'))
    throw new Error('Expected the local Resend key');
  let code: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await fetch(new URL('/emails', origin), {
          redirect: 'error',
          headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY },
        });
        if (!response.ok) throw new Error('Unable to read local Resend inbox');
        const { data } = (await response.json()) as {
          data: Array<{ to: string[]; created_at: string; text: string }>;
        };
        const message = data
          .filter(
            row =>
              row.to.includes(email) &&
              Date.parse(row.created_at) >= startedAtMs
          )
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
          .find(row => row.text?.includes('Jovie verification code'));
        code = message?.text.match(/\b\d{6}\b/u)?.[0];
        return Boolean(code);
      },
      { timeout: timeoutMs }
    )
    .toBe(true);
  if (!code) throw new Error('No fresh local sign-in code');
  return code;
}

export async function prepareGoldenPathEmailOtp(
  page: Page,
  options: BetterAuthEmailOtpOptions
): Promise<BetterAuthEmailOtpPreparation> {
  if (!isPreviewCertification()) {
    return prepareBetterAuthEmailOtp(
      page,
      checkoutOrigin() ? { ...options, resolveOtp: readLocalOtp } : options
    );
  }
  const origin = requirePreviewEnvironment();
  if (
    !isProductionCanaryOtpEmail(options.email) ||
    (options.recovery &&
      !isProductionCanaryOtpEmail(options.recovery.initialEmail))
  ) {
    throw new Error(
      'Golden Path Preview auth requires owned canary identities.'
    );
  }
  await primeVercelBypassCookie(page, origin);
  return prepareBetterAuthEmailOtp(page, {
    ...options,
    resolveOtp: request => {
      requirePreviewEnvironment();
      assertExactNavigationUrl(page.url(), origin, 'Golden Path OTP entry');
      return waitForProductionAuthOtp(request);
    },
  });
}

// Exercise a second confirmation against the real script engine. Only the
// replacement address should persist through reload, sign-in and checkout.
export async function editSavedAddress(page: Page, handle: string) {
  const input = page.getByLabel('Your Address', { exact: true });
  const first = handle + 'draft';
  await input.fill(first);
  await page.getByTestId('onboarding-confirm-handle').click();
  await expect(
    page
      .locator('[data-onboarding-save]')
      .getByText('jov.ie/' + first, { exact: true })
      .first()
  ).toBeVisible();
  await page.getByTestId('onboarding-step-back').click();
  await expect(input).toHaveValue(first);
  await input.fill(handle);
}

// The separate provider recovery probe on /signup is outside the /start flow.
export function observeSetupStarts(page: Page) {
  const steps: { step: string; outcome: string; reason?: string }[] = [];
  page.on('request', request => {
    if (
      request.method() !== 'POST' ||
      new URL(request.url()).pathname !== '/api/journey/step' ||
      new URL(request.headers().referer ?? page.url()).pathname !== '/start'
    )
      return;
    const {
      funnel,
      step,
      outcome = 'reached',
      reason,
    } = request.postDataJSON();
    if (
      funnel === 'artist_signup' &&
      (step === 'auth_start' || step === 'qualified')
    )
      steps.push({ step, outcome, reason });
  });
  return async (fallback: string) => {
    const decision = fallback.split(':')[0];
    const qualification =
      decision === 'waitlist'
        ? { step: 'qualified', outcome: 'dropped', reason: 'waitlist' }
        : { step: 'qualified', outcome: 'reached' };
    await expect
      .poll(() => steps, { message: `Signup events for ${decision}` })
      .toEqual([qualification, { step: 'auth_start', outcome: 'reached' }]);
  };
}

// Funnel rows deliberately carry no user identifier. Only the serial test
// database isolates this synthetic signup. Never count a shared preview.
export async function observeSetupCompletion(
  sql: ReturnType<typeof neon<false, false>>
) {
  if (isPreviewCertification()) return async () => {};
  const [start] = await sql`SELECT clock_timestamp()::text AS boundary`;
  return async () => {
    const events = await sql`
 SELECT properties->>'step' AS step
 FROM server_analytics_events
 WHERE event_name='funnel_step' AND created_at >= ${start.boundary}::timestamptz
 AND properties->>'funnel_id'='artist_signup'
 AND properties->>'cohort'='synthetic'
 AND properties->>'surface'='server'
 AND properties->>'step' IN ('auth_success','claim_complete')
 ORDER BY created_at`;
    expect(events.map(row => row.step)).toEqual([
      'auth_success',
      'claim_complete',
    ]);
  };
}
