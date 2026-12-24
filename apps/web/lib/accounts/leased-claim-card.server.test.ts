// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ close: vi.fn(), captureError: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/claim/claim-verification-review.server', () => ({
  closeClaimVerificationCard: mocks.close,
}));

import { closeLeasedClaimCard } from './leased-claim-card.server';

const card = { profileId: 'profile-1', reopenCount: 1 };

describe('closeLeasedClaimCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('closes that round of the card as the cleanup, not as a person', async () => {
    await expect(closeLeasedClaimCard(card)).resolves.toBeUndefined();
    expect(mocks.close.mock.calls).toEqual([
      [
        {
          ...card,
          comment: 'Test account removed by the scheduled cleanup.',
          closedBy: 'system:test-account-cleanup',
        },
      ],
    ]);
    expect(mocks.captureError).not.toHaveBeenCalled();
  });

  it('reports and throws when the card may still be open, so the account is kept', async () => {
    const error = new Error('store down');
    mocks.close.mockRejectedValueOnce(error);
    await expect(closeLeasedClaimCard(card)).rejects.toThrow('store down');
    expect(mocks.captureError).toHaveBeenCalledWith(
      'Leased test account claim card not closed',
      error,
      { profileId: 'profile-1' }
    );
  });
});
