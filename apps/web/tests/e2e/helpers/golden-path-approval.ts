import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { type BrowserContext, expect } from '@playwright/test';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import type { GoldenPathBillingContext } from './golden-path-billing';
import {
  assertPreviewCertificationReady,
  isPreviewCertification,
  prepareGoldenPathEmailOtp,
} from './golden-path-preview';

export async function applyApprovalAndRetryClaim({
  databaseUrl,
  page,
  profileId,
  appUserId,
  betterAuthUserId,
  email,
  handle,
  conversationId,
  spotifyArtistId,
  settings,
  onboardingCookies,
  sessionsRevoked,
}: Omit<GoldenPathBillingContext, 'claimId' | 'browser'> & {
  readonly settings: unknown;
  readonly onboardingCookies: Awaited<ReturnType<BrowserContext['cookies']>>;
  readonly sessionsRevoked: boolean;
}) {
  if (
    databaseUrl !== process.env.DATABASE_URL ||
    process.env.VERCEL_ENV === 'production'
  )
    throw new Error('Unexpected operator database');
  const sql = neon(databaseUrl);
  const pending = readClaimVerification(settings);
  if (isPreviewCertification()) assertPreviewCertificationReady();
  else if (process.env.E2E_TEST_MODE !== '1') {
    throw new Error(
      'Operator fixture requires the isolated Golden Path database'
    );
  }
  if (
    pending?.status !== 'pending_verification' ||
    !pending?.proofOnly ||
    pending.spotifyArtistId !== spotifyArtistId
  )
    throw new Error('Expected pending artist proof');
  // Only this run's test profile may render to the anonymous fan. Preserve
  // concurrent import settings and compare the exact proof we just read.
  const scoped = await sql`
      UPDATE creator_profiles cp
      SET settings = cp.settings || '{"testProfileDirectUrlExempt":true}'::jsonb
      FROM users u
      WHERE cp.id = ${profileId} AND cp.user_id = u.id AND u.id = ${appUserId}
        AND u.better_auth_user_id = ${betterAuthUserId} AND u.is_admin IS FALSE
        AND cp.username_normalized = ${handle.toLowerCase()} AND cp.is_public IS FALSE
        AND cp.settings->'claimVerification' = ${JSON.stringify(pending)}::jsonb
      RETURNING cp.id
    `;
  expect(scoped).toEqual([{ id: profileId }]);

  // The importer uses dynamic server imports. Run the real decision under
  // tsx in its own process so Playwright cannot transform the DB modules.
  const operator = fork(join(__dirname, 'golden-path-operator.ts'), [], {
    execArgv: ['--import', 'tsx'],
  });
  const closed = once(operator, 'close');
  operator.send(profileId);
  const [code] = await closed;
  expect(code, 'Golden Path operator approval failed').toBe(0);

  // The local billing walk explicitly revokes every session to test stale cookies.
  if (sessionsRevoked) {
    const auth = await prepareGoldenPathEmailOtp(page, {
      email,
      entryPath: '/signin',
    });
    try {
      expect((await auth.submit()).betterAuthUserId).toBe(betterAuthUserId);
    } finally {
      await auth.dispose();
    }
  }
  // Replaying the authenticated handoff must preserve the approved identity.
  expect(onboardingCookies.length).toBeGreaterThan(0);
  await page.context().addCookies(onboardingCookies);
  const retry = await page.request.post('/api/onboarding/claim', { data: {} });
  expect(retry.status()).toBe(200);
  expect(await retry.json()).toMatchObject({
    claimed: 0,
    alreadyClaimed: true,
    conversationId,
    profile: { profileId, handle },
  });
}
