import { cookies } from 'next/headers';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import { linkOnboardingSessionReplaysToUser } from '@/lib/analytics/signup-replay.server';
import { captureError } from '@/lib/error-tracking';
import { ACQUISITION_COOKIE_NAME } from '@/lib/tracking/consent';
import { isWaitlistGateEnabled } from '@/lib/waitlist/settings';

const CLAIM_ERROR_CONTEXT = {
  route: '/api/onboarding/claim',
  method: 'POST',
} as const;

/** Best effort: tie this visitor's session replays to the new account. */
export async function linkClaimReplaysBestEffort(
  sessionId: string,
  userId: string
): Promise<void> {
  await linkOnboardingSessionReplaysToUser(sessionId, userId).catch(error =>
    captureError('Onboarding replay link failed', error, CLAIM_ERROR_CONTEXT)
  );
}

/** Waitlist gate lookup for the claim; fails closed (gated) on lookup errors. */
export async function isClaimAccessControlled(): Promise<boolean> {
  return isWaitlistGateEnabled().catch(async error => {
    await captureError(
      'Onboarding claim gate lookup failed',
      error,
      CLAIM_ERROR_CONTEXT
    );
    return true;
  });
}

/** Journey-keyed golden-path stage. Never throws; no consent cookie, no row. */
export async function recordClaimedStage(): Promise<void> {
  try {
    const cookieStore = await cookies();
    await recordArtistOfferStage(
      cookieStore.get(ACQUISITION_COOKIE_NAME)?.value,
      'claimed'
    );
  } catch {
    // Measurement only: a request without a cookie store records nothing.
  }
}
