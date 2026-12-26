import { registerHooks } from 'node:module';
import { neon } from '@neondatabase/serverless';
import { type BrowserContext, expect } from '@playwright/test';
import { require as tsxRequire } from 'tsx/cjs/api';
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

  // Playwright runs in Node. Resolve only the server-only marker as a server
  // import, without switching React itself into component-server mode.
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === 'server-only'
        ? next(specifier, {
            ...context,
            conditions: [...context.conditions, 'react-server'],
          })
        : next(specifier, context);
    },
  });
  try {
    const {
      decideClaimVerification,
    }: typeof import('@/lib/claim/claim-verification-review.server') =
      tsxRequire(
        '../../../lib/claim/claim-verification-review.server.ts',
        __filename
      );
    // The operator decision owns the identity lock, link and catalog import.
    const decision = await decideClaimVerification({
      profileId,
      decision: 'approve',
      decidedBy: null,
      reason: 'Golden Path approval fixture',
      fromCard: true,
    });
    expect(decision.outcome).toBe('decided');
  } finally {
    hooks.deregister();
  }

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
