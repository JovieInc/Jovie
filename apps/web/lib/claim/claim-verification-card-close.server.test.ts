// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  decideCard: vi.fn(),
  refund: vi.fn(),
  recordStage: vi.fn(),
  update: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { update: mocks.update } }));
vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  decideSummerCard: mocks.decideCard,
}));
vi.mock('@/lib/stripe/claim-rejection-refund', () => ({
  refundFirstMonthAndCancel: mocks.refund,
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mocks.recordStage,
}));
vi.mock('@/lib/discography/spotify-import', () => ({
  syncReleasesFromSpotify: vi.fn(),
}));

import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  claimVerificationCardKey,
  closeClaimVerificationCard,
} from './claim-verification-review.server';

const input = {
  profileId: 'profile-1',
  reopenCount: 1,
  comment: 'Removed.',
  closedBy: 'system:cleanup',
};

describe('closeClaimVerificationCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('closes only that round of the card, as the system, without deciding the claim', async () => {
    mocks.decideCard.mockResolvedValue({
      outcome: 'decided',
      card: { status: 'rejected' },
    });
    await closeClaimVerificationCard(input);
    expect(mocks.decideCard.mock.calls).toEqual([
      [
        {
          id: summerCardId(claimVerificationCardKey('profile-1', 1)),
          decision: 'reject',
          resolution: 'default',
          comment: 'Removed.',
          decidedBy: 'system:cleanup',
        },
      ],
    ]);
    // Deciding the claim is what refunds, counts a rejection and writes it.
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.recordStage).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    { outcome: 'not_found' },
    { outcome: 'already_decided', card: { status: 'rejected' } },
  ])('needs nothing when the card is $outcome', async result => {
    mocks.decideCard.mockResolvedValue(result);
    await expect(closeClaimVerificationCard(input)).resolves.toBeUndefined();
  });

  it('throws when the card is still open', async () => {
    mocks.decideCard.mockResolvedValueOnce({
      outcome: 'already_decided',
      card: { status: 'pending' },
    });
    await expect(closeClaimVerificationCard(input)).rejects.toThrow(
      'still open'
    );
  });
});
