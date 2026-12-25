import { neon } from '@neondatabase/serverless';
import { type BrowserContext, expect } from '@playwright/test';
import {
  decideClaimVerificationRecord,
  readClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import type { GoldenPathBillingContext } from './golden-path-billing';
import { prepareGoldenPathEmailOtp } from './golden-path-preview';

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
  const sql = neon(databaseUrl);
  const pending = readClaimVerification(settings);
  const approved = decideClaimVerificationRecord(pending, {
    decision: 'approve',
    decidedAt: new Date(),
    decidedBy: null,
    reason: 'Golden Path approval fixture',
  });
  if (
    !approved ||
    !pending?.proofOnly ||
    pending.spotifyArtistId !== spotifyArtistId
  )
    throw new Error('Expected pending artist proof');
  // Only this run's test profile may render to the anonymous fan. Preserve
  // concurrent import settings and compare the exact proof we just read.
  const verified = await sql`
      UPDATE creator_profiles cp
      SET settings = cp.settings || ${JSON.stringify(withClaimVerification({ testProfileDirectUrlExempt: true }, approved))}::jsonb
      FROM users u
      WHERE cp.id = ${profileId} AND cp.user_id = u.id AND u.id = ${appUserId}
        AND u.better_auth_user_id = ${betterAuthUserId} AND u.is_admin IS FALSE
        AND cp.username_normalized = ${handle.toLowerCase()} AND cp.is_public IS FALSE
        AND cp.settings->'claimVerification' = ${JSON.stringify(pending)}::jsonb
      RETURNING cp.id
    `;
  expect(verified).toEqual([{ id: profileId }]);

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
  // Only the real, authenticated onboarding handoff may attach the identity,
  // publish the profile and start the import. Replay this run's signed cookie.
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
