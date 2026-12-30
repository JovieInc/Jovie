import 'server-only';

import { captureError } from '@/lib/error-tracking';
import type { LeasedClaimCard } from './leased-claim-cards';

const CLOSED_BY = 'system:test-account-cleanup';

/**
 * Closes a leased test account's "Verify artist claim" card with no decision
 * from the founder, so it leaves the Ovie inbox before the profile goes.
 * Throws when the card may still be open.
 */
export async function closeLeasedClaimCard(
  card: LeasedClaimCard
): Promise<void> {
  try {
    // Lazy: this pulls in billing and the Ovie inbox, which most cleanup runs
    // never need.
    const { closeClaimVerificationCard } = await import(
      '@/lib/claim/claim-verification-review.server'
    );
    await closeClaimVerificationCard({
      ...card,
      comment: 'Test account removed by the scheduled cleanup.',
      closedBy: CLOSED_BY,
    });
  } catch (error) {
    await captureError('Leased test account claim card not closed', error, {
      profileId: card.profileId,
    });
    throw error;
  }
}
