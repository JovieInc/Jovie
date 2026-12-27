import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markClaimVerificationPaid } from './claim-payment';
import { buildClaimVerificationRequest } from './claim-verification';
import { fileClaimVerificationCard } from './claim-verification-review.server';

const mocks = vi.hoisted(() => ({
  env: { CLAIM_REVIEW_SMS_TO: 'operator' },
  submitCard: vi
    .fn()
    .mockResolvedValue({ outcome: 'created', card: { id: 'review' } }),
  sms: vi.fn().mockResolvedValue({ success: true }),
  logError: vi.fn(),
  captureError: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/constants/domains', async importOriginal => ({
  ...(await importOriginal<typeof import('@/constants/domains')>()),
  BASE_URL: 'https://jov.ie',
}));
vi.mock('@/lib/stripe/claim-rejection-refund', () => ({}));
vi.mock('@/lib/discography/spotify-import', () => ({}));
vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  fileSummerCard: mocks.submitCard,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), error: mocks.logError },
}));
vi.mock('@/lib/env-server', () => ({
  env: mocks.env,
}));
vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  sendOutboundSms: mocks.sms,
}));

const pending = markClaimVerificationPaid(
  buildClaimVerificationRequest({
    spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
    artistName: 'Famous Artist',
    reach: 2_400_000,
    paid: false,
    now: new Date('2026-10-21T08:00:00.000Z'),
  }),
  new Date('2026-10-21T08:05:00.000Z'),
  'journey-1'
)!;

beforeEach(() => {
  vi.clearAllMocks();
});
describe('claim verification review', () => {
  it('reports a missing destination without contacting the provider', async () => {
    mocks.env.CLAIM_REVIEW_SMS_TO = '';
    try {
      await fileClaimVerificationCard({
        profileId: 'profile',
        handle: 'artist',
        record: pending,
      });
      expect(mocks.sms).not.toHaveBeenCalled();
      expect(mocks.logError).toHaveBeenCalledWith('Claim review SMS failed', {
        cardId: 'review',
        reason: 'missing_destination',
      });
    } finally {
      mocks.env.CLAIM_REVIEW_SMS_TO = 'operator';
    }
  });
  it('texts only on creation, including a new round, without claimant details', async () => {
    const input = {
      profileId: 'profile',
      handle: 'artist',
      record: { ...pending, proofCode: 'private-proof' },
      requesterEmail: 'private@example.com',
    };
    await fileClaimVerificationCard(input);
    for (const outcome of ['replayed', 'revised']) {
      mocks.submitCard.mockResolvedValueOnce({
        outcome,
        card: { id: 'review' },
      });
      await fileClaimVerificationCard(input);
    }
    expect(mocks.sms).toHaveBeenCalledTimes(1);
    expect(mocks.sms).toHaveBeenCalledWith({
      to: 'operator',
      body: 'Famous Artist: a claim is waiting. https://jov.ie/app/ov/inbox?case=summer-card%3Areview',
    });
    mocks.submitCard.mockResolvedValueOnce({
      outcome: 'created',
      card: { id: 'second' },
    });
    await fileClaimVerificationCard({
      ...input,
      record: { ...pending, reopenCount: 1 },
    });
    expect(mocks.sms).toHaveBeenCalledTimes(2);
    expect(mocks.sms.mock.lastCall?.[0].body).toContain('summer-card%3Asecond');
  });

  it.each(['failure', 'exception'])(
    'keeps the card filed on SMS %s',
    async mode => {
      if (mode === 'failure')
        mocks.sms.mockResolvedValueOnce({ success: false, error: 'private' });
      else mocks.sms.mockRejectedValueOnce(new Error('private'));
      await expect(
        fileClaimVerificationCard({
          profileId: 'profile',
          handle: 'artist',
          record: pending,
        })
      ).resolves.toBeUndefined();
      expect(mocks.submitCard).toHaveBeenCalledOnce();
      expect(mocks.logError).toHaveBeenCalledOnce();
      expect(mocks.captureError).toHaveBeenCalledOnce();
      expect(JSON.stringify(mocks.logError.mock.calls)).not.toContain(
        'private'
      );
      expect(mocks.captureError.mock.calls[0][1].message).not.toContain(
        'private'
      );
    }
  );
});
