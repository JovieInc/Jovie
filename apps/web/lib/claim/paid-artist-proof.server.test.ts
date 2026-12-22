import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A waitlisted artist can pay before they are admitted. Their request is then
 * already open and paid, and admission must still leave them a way to prove
 * the page is theirs: without `proofOnly` the account screens read the hidden
 * page as unfinished sign-up and lock the buyer out.
 */
const h = vi.hoisted(() => ({
  rows: [] as unknown[][],
  saved: [] as { settings?: unknown }[],
  submitCard: vi.fn(),
  queueRecheck: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => h.rows.shift() ?? [] }),
      }),
    }),
    update: () => ({
      set: (values: { settings?: unknown }) => {
        h.saved.push(values);
        return { where: async () => undefined };
      },
    }),
  },
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  submitSummerCard: h.submitCard,
  closeSummerCard: vi.fn(),
}));
vi.mock('./reach-recheck-queue.server', () => ({
  queueClaimReachRecheck: h.queueRecheck,
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn(),
}));
vi.mock('@/lib/stripe/claim-rejection-refund', () => ({
  refundFirstMonthAndCancel: vi.fn(),
}));
vi.mock('@/lib/discography/spotify-import', () => ({}));
vi.mock('@/lib/ingestion/session', () => ({}));
vi.mock('@/lib/cache/profile', () => ({}));
vi.mock('@/lib/profile/spotify-profile-identity', () => ({}));
vi.mock('@/lib/spotify', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { buildClaimVerificationRequest } from './claim-verification';
import { requestClaimVerification } from './claim-verification.server';
import { buildReachHold } from './reach-hold';

const ARTIST = { spotifyArtistId: 'artist-a', artistName: 'Paid Artist' };
const NOW = new Date('2026-12-01T08:00:00.000Z');

const admit = (claimVerification: unknown) => {
  h.rows = [
    [{ settings: { keep: true, claimVerification }, handle: 'paid' }],
    [{ email: 'buyer@example.test' }],
  ];
  return requestClaimVerification({
    ...ARTIST,
    profileId: 'profile-1',
    reach: 90_000,
    paid: false,
    proofOnly: true,
    now: NOW,
  });
};

describe('an artist who paid before they were admitted', () => {
  beforeEach(() => {
    h.saved = [];
    h.queueRecheck.mockReset().mockResolvedValue(undefined);
    h.submitCard.mockReset().mockResolvedValue({ outcome: 'created' });
  });

  it('gets a proof code and keeps their payment', async () => {
    const paid = buildClaimVerificationRequest({
      ...ARTIST,
      reach: 90_000,
      paid: true,
      now: NOW,
    });
    expect(paid.paidAt).not.toBeNull();

    const record = await admit(paid);

    expect(record).toMatchObject({
      status: 'pending_verification',
      proofOnly: true,
      proofCode: expect.any(String),
      paidAt: paid.paidAt,
    });
    expect(h.saved[0]?.settings).toMatchObject({
      keep: true,
      claimVerification: { proofOnly: true, paidAt: paid.paidAt },
    });
    // The reviewer must still see that rejecting refunds a real payment.
    const body = String(h.submitCard.mock.calls[0]?.[0]?.body);
    expect(body).toContain('Reject refunds the first month');
    expect(body).not.toContain('Nothing was paid');
  });

  it('stays out of review while their reach is still unknown', async () => {
    const held = buildReachHold({ ...ARTIST, paid: true, now: NOW });

    await expect(admit(held)).resolves.toMatchObject({ proofOnly: true });

    expect(h.queueRecheck).toHaveBeenCalledWith('profile-1', 'artist-a');
    expect(h.submitCard).not.toHaveBeenCalled();
  });
});
