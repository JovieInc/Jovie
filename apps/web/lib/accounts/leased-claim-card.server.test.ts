// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  decideCard: vi.fn(),
  decideClaim: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  decideSummerCard: mocks.decideCard,
}));
vi.mock('@/lib/claim/claim-verification-review.server', () => ({
  claimVerificationCardKey: (id: string, round: number) => `key:${id}:${round}`,
  decideClaimVerification: mocks.decideClaim,
}));

import { summerCardId } from '@/lib/ovie/summer-card-digest';
import { closeLeasedClaimCard } from './leased-claim-card.server';

const card = { profileId: 'profile-1', reopenCount: 1 };

describe('closeLeasedClaimCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('closes only that round of the card, as the system, without deciding the claim', async () => {
    mocks.decideCard.mockResolvedValue({
      outcome: 'decided',
      card: { status: 'rejected' },
    });
    await closeLeasedClaimCard(card);
    expect(mocks.decideCard.mock.calls).toEqual([
      [
        {
          id: summerCardId('key:profile-1:1'),
          decision: 'reject',
          resolution: 'default',
          comment: 'Test account removed by the scheduled cleanup.',
          decidedBy: 'system:test-account-cleanup',
        },
      ],
    ]);
    // Deciding the claim is what refunds, emails and counts a rejection.
    expect(mocks.decideClaim).not.toHaveBeenCalled();
  });

  it.each([
    { outcome: 'not_found' },
    { outcome: 'already_decided', card: { status: 'rejected' } },
  ])('needs nothing when the card is $outcome', async result => {
    mocks.decideCard.mockResolvedValue(result);
    await expect(closeLeasedClaimCard(card)).resolves.toBeUndefined();
  });

  it('reports and throws when the card is still open', async () => {
    mocks.decideCard.mockResolvedValueOnce({
      outcome: 'already_decided',
      card: { status: 'pending' },
    });
    await expect(closeLeasedClaimCard(card)).rejects.toThrow('still open');
    mocks.decideCard.mockRejectedValueOnce(new Error('store down'));
    await expect(closeLeasedClaimCard(card)).rejects.toThrow('store down');
    expect(mocks.captureError).toHaveBeenCalledTimes(2);
  });
});
