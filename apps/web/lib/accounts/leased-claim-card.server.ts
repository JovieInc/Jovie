import 'server-only';

import { captureError } from '@/lib/error-tracking';
import type { LeasedClaimCard } from './dogfood-tmp-cleanup';

const CLOSED_BY = 'system:test-account-cleanup';

/**
 * Closes a leased test account's "Verify artist claim" card with no decision
 * from the founder, so it leaves the Ovie inbox before the profile goes.
 *
 * Only the card closes. The claim itself is never decided, because a claim
 * rejection can refund, email the artist and count in the offer funnel, and
 * the claim goes away with the profile. A card already settled or never filed
 * needs nothing. Throws when the card may still be open.
 */
export async function closeLeasedClaimCard(
  card: LeasedClaimCard
): Promise<void> {
  try {
    // Lazy: these pull in billing and the Ovie inbox, which most cleanup
    // runs never need.
    const [{ claimVerificationCardKey }, { summerCardId }, filing] =
      await Promise.all([
        import('@/lib/claim/claim-verification-review.server'),
        import('@/lib/ovie/summer-card-digest'),
        import('@/lib/ovie/summer-card-filing.server'),
      ]);
    const result = await filing.decideSummerCard({
      id: summerCardId(
        claimVerificationCardKey(card.profileId, card.reopenCount)
      ),
      decision: 'reject',
      resolution: 'default',
      comment: 'Test account removed by the scheduled cleanup.',
      decidedBy: CLOSED_BY,
    });
    if (result.outcome !== 'not_found' && result.card.status === 'pending') {
      throw new Error('The card is still open');
    }
  } catch (error) {
    await captureError('Leased test account claim card not closed', error, {
      profileId: card.profileId,
    });
    throw error;
  }
}
