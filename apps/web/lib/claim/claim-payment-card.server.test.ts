import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

/**
 * An artist admitted free gets a review card, then may pay while they wait.
 * Stripe's events and our decision can land in any order, and what is safe is
 * decided by SQL guards across the claim, the card and the lease together, so
 * this runs the real code on real PostgreSQL (PGlite).
 */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  refill: vi.fn(),
  refund: vi.fn(),
  refundStatus: vi.fn(),
  beforeLink: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (operation: (tx: unknown) => Promise<unknown>) =>
    h.db.transaction(tx => operation(tx)),
}));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: async (
    operation: (tx: unknown) => Promise<unknown>
  ) => {
    await h.beforeLink();
    return h.db.transaction(tx => operation(tx));
  },
}));
vi.mock('@/lib/approvals/queue.server', () => ({
  approvalQueue: { refill: h.refill, closeForSource: vi.fn() },
}));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/discography/spotify-import', () => ({
  syncReleasesFromSpotify: vi.fn(),
}));
vi.mock('@/lib/stripe/claim-rejection-refund', () => ({
  refundFirstMonthAndCancel: h.refund,
  readClaimRefundStatus: h.refundStatus,
}));

import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  summerCardId,
  summerCardRevision,
} from '@/lib/ovie/summer-card-digest';
import { getSummerCard } from '@/lib/ovie/summer-card-filing.server';
import { cardAwaitsProofReview } from './artist-proof';
import {
  issueArtistProofCode,
  readArtistProof,
  requestMoreProof,
  sendArtistProof,
} from './artist-proof.server';
import {
  buildClaimVerificationRequest,
  readClaimVerification,
} from './claim-verification';
import {
  markClaimPaymentsReversed,
  markClaimVerificationsPaid,
} from './claim-verification.server';
import {
  claimVerificationCardKey,
  decideClaimVerification,
  fileClaimVerificationCard,
} from './claim-verification-review.server';

const admitted = buildClaimVerificationRequest({
  spotifyArtistId: 'FictionalSun0000000001',
  artistName: 'Fictional Sun',
  reach: 50_000,
  paid: false,
  proofOnly: true,
  now: new Date('2026-12-21T08:00:00.000Z'),
});

let userId = '';
let profileId = '';

const claim = async () => {
  const [row] = await h.db
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId));
  return readClaimVerification(row?.settings);
};
const card = (round = 0) =>
  getSummerCard(summerCardId(claimVerificationCardKey(profileId, round)));
const setSubscription = (stripeSubscriptionId: string | null) =>
  h.db.update(users).set({ stripeSubscriptionId }).where(eq(users.id, userId));
/** The billing update runs before the claim update in every webhook. */
const pay = async (subscriptionId: string, at = '2026-12-21T09:00:00.000Z') => {
  await setSubscription(subscriptionId);
  return markClaimVerificationsPaid({
    appUserId: userId,
    paidAt: new Date(at),
    acquisitionId: null,
    subscriptionId,
  });
};
const refundArrives = async (subscriptionId: string) => {
  await setSubscription(null);
  await markClaimPaymentsReversed({
    appUserId: userId,
    subscriptionId,
    reversedAt: new Date('2026-12-21T10:00:00.000Z'),
  });
};
const decide = (decision: 'approve' | 'reject') =>
  decideClaimVerification({ profileId, decision, decidedBy: 'tim@jov.ie' });

describe('an admitted artist who pays while their claim waits', () => {
  beforeAll(async () => {
    const dir = path.join(process.cwd(), 'drizzle', 'migrations');
    const journal = JSON.parse(
      readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
    ) as { entries: { tag: string }[] };
    for (const { tag } of journal.entries) {
      await h.client.exec(
        readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
          '--> statement-breakpoint',
          ''
        )
      );
    }
  }, 180_000);
  afterAll(async () => h.client.close());

  beforeEach(async () => {
    vi.clearAllMocks();
    h.refund.mockResolvedValue({
      refundId: 're_1',
      amount: 1200,
      canceled: true,
    });
    await h.client.exec(
      'TRUNCATE ovie_operating_kv, creator_profiles, users CASCADE'
    );
    const [user] = await h.db
      .insert(users)
      .values({ email: 'artist@example.test', userStatus: 'active' })
      .returning({ id: users.id });
    const [profile] = await h.db
      .insert(creatorProfiles)
      .values({
        userId: user!.id,
        creatorType: 'artist',
        username: 'mid',
        usernameNormalized: 'mid',
        isPublic: false,
        settings: { claimVerification: admitted },
      })
      .returning({ id: creatorProfiles.id });
    userId = user!.id;
    profileId = profile!.id;
    await fileClaimVerificationCard({
      profileId,
      handle: 'mid',
      record: admitted,
      requesterEmail: 'artist@example.test',
    });
  });

  it('updates the waiting card instead of failing the payment', async () => {
    const before = await card();
    expect(before?.body).toContain('Nothing was paid');
    h.refill.mockClear();

    await expect(pay('sub_1')).resolves.toBe(1);

    const after = await card();
    expect(after?.status).toBe('pending');
    expect(after?.body).toContain('Reject refunds the first month');
    expect(after?.body).toContain('artist@example.test');
    expect(after?.body).not.toContain('Nothing was paid');
    // How long the artist has waited is counted from the first filing.
    expect(after?.createdAt).toBe(before?.createdAt);
    // The inbox keeps its own copy: it must be told, and see a new revision.
    expect(h.refill).toHaveBeenCalledTimes(1);
    expect(summerCardRevision(after!)).not.toBe(summerCardRevision(before!));
  });

  it('changes nothing when Stripe delivers the payment again', async () => {
    await pay('sub_1');
    const once = await card();
    await expect(pay('sub_1', '2026-12-21T09:00:05.000Z')).resolves.toBe(0);
    await expect(card()).resolves.toEqual(once);
  });

  it('stops promising a refund once the payment was refunded', async () => {
    await pay('sub_1');
    await refundArrives('sub_1');
    expect((await card())?.body).toContain('there is nothing to refund');
    // A late copy of the refunded payment does not count as a new one.
    await expect(pay('sub_1')).resolves.toBe(0);
    await setSubscription(null);

    await expect(decide('reject')).resolves.toMatchObject({
      outcome: 'decided',
    });
    expect(h.refund).not.toHaveBeenCalled();
  });

  it('counts a second payment made after a refund', async () => {
    await pay('sub_1');
    await refundArrives('sub_1');
    await expect(pay('sub_2', '2026-12-21T11:00:00.000Z')).resolves.toBe(1);
    expect((await card())?.body).toContain('Reject refunds the first month');
  });

  it('refunds a rejected artist whose subscription already ended', async () => {
    await pay('sub_1');
    await setSubscription(null);
    await expect(decide('reject')).resolves.toMatchObject({
      outcome: 'decided',
    });
    expect(h.refund).toHaveBeenCalledWith(
      expect.objectContaining({ subscriptionId: 'sub_1' })
    );
  });

  it('keeps the payment when it lands while we approve', async () => {
    h.beforeLink.mockImplementationOnce(() => pay('sub_1'));
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'in_progress',
    });
    expect(await claim()).toMatchObject({
      status: 'pending_verification',
      paidSubscriptionId: 'sub_1',
    });
    await expect(decide('approve')).resolves.toMatchObject({
      outcome: 'decided',
      record: { status: 'verified', paidSubscriptionId: 'sub_1' },
    });
    expect((await card())?.status).toBe('approved');
  });

  it('keeps the payment when it lands while we reject, and refunds it', async () => {
    await setSubscription('sub_1');
    h.refund.mockImplementationOnce(async () => {
      await pay('sub_1');
      return { refundId: 're_1', amount: 1200, canceled: true };
    });
    await expect(decide('reject')).resolves.toEqual({ outcome: 'in_progress' });
    expect((await card())?.status).toBe('pending');
    await expect(decide('reject')).resolves.toMatchObject({
      outcome: 'decided',
      record: { status: 'rejected', refundId: 're_1' },
    });
    const keys = h.refund.mock.calls.map(([input]) => input.idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('shows the refund id to the claimant only when Stripe confirms it', async () => {
    await setSubscription('sub_1');
    await pay('sub_1');
    await decide('reject');

    for (const status of ['pending', 'failed', null, 'succeeded'] as const) {
      h.refundStatus.mockResolvedValueOnce(status);
      expect(await readArtistProof(userId)).toMatchObject({
        refundStatus: status,
        record: { refundId: status === 'succeeded' ? 're_1' : null },
      });
    }
    expect((await claim())?.refundId).toBe('re_1');
  });

  it('asks us again when an artist pays after we rejected them', async () => {
    await decide('reject');
    expect(h.refund).not.toHaveBeenCalled();
    const decided = await card();
    expect(decided?.status).toBe('rejected');

    await expect(pay('sub_1', '2026-12-22T09:00:00.000Z')).resolves.toBe(1);

    await expect(card()).resolves.toEqual(decided);
    const second = await card(1);
    expect(second?.status).toBe('pending');
    expect(second?.body).toContain('We rejected this claim before');

    await decide('reject');
    expect(h.refund).toHaveBeenCalledWith(
      expect.objectContaining({ subscriptionId: 'sub_1' })
    );
    // Stripe repeating that payment must not start a third round.
    await expect(pay('sub_1', '2026-12-22T09:00:05.000Z')).resolves.toBe(0);
    await expect(card(2)).resolves.toBeNull();
    expect((await claim())?.status).toBe('rejected');
  });

  it('ignores a late event for a payment the rejection already refunded', async () => {
    await setSubscription('sub_1');
    await decide('reject');
    expect(h.refund).toHaveBeenCalledTimes(1);
    await expect(pay('sub_1')).resolves.toBe(0);
    expect((await claim())?.status).toBe('rejected');
    await expect(card(1)).resolves.toBeNull();
  });

  it('leaves an approved claim and its card alone', async () => {
    await decide('approve');
    const decided = await card();
    await expect(pay('sub_1')).resolves.toBe(0);
    await expect(card()).resolves.toEqual(decided);
    expect((await claim())?.status).toBe('verified');
  });

  describe('and proves who they are', () => {
    const sendProof = async (place: 'spotify_bio' | 'x_bio' = 'spotify_bio') =>
      sendArtistProof(userId, {
        code: (await claim())?.proofCode ?? '',
        place,
      });

    it('puts the code and where to look on the waiting card', async () => {
      const before = await card();
      await expect(issueArtistProofCode(userId)).resolves.toBe(true);
      const code = (await claim())?.proofCode;
      expect(code).toBeTruthy();
      expect((await card())?.body).toContain('has not told us it is in place');

      await expect(sendProof('x_bio')).resolves.toBe(true);

      const after = await card();
      expect(after?.status).toBe('pending');
      expect(after?.body).toContain(`Look for ${code} in their X bio.`);
      expect(after?.body).toContain('Decide by');
      expect(after?.facts).toEqual([
        `Look for ${code} in their X bio. Their Spotify artist page must link to it.`,
        expect.stringMatching(/^Decide by .+ Pacific\.$/u),
      ]);
      expect(after?.createdAt).toBe(before?.createdAt);
      const [profile] = await h.db.select().from(creatorProfiles);
      expect(profile?.isPublic).toBe(false);
      expect((await claim())?.status).toBe('pending_verification');
      expect(h.refund).not.toHaveBeenCalled();
    });

    it('keeps a code that still works, and refuses a wrong one', async () => {
      await issueArtistProofCode(userId);
      const code = (await claim())?.proofCode;
      await expect(issueArtistProofCode(userId)).resolves.toBe(false);
      await expect(
        sendArtistProof(userId, { code: 'old', place: 'x_bio' })
      ).resolves.toBe(false);
      expect((await claim())?.proofCode).toBe(code);
      expect((await claim())?.proofSentAt).toBeUndefined();
    });

    it('shows both the payment and the proof, whichever came first', async () => {
      await issueArtistProofCode(userId);
      await sendProof();
      await pay('sub_1');
      expect((await card())?.body).toContain('Reject refunds the first month');
      expect((await card())?.body).toContain('in their Spotify bio.');
      expect((await card())?.facts).toEqual([
        expect.stringMatching(/in their Spotify bio\.$/u),
        expect.stringMatching(/^Decide by .+ Pacific\.$/u),
        'Rejecting this claim cancels the subscription and refunds the first month.',
      ]);
    });

    it('makes the reviewer decide again when proof lands mid-approval', async () => {
      await issueArtistProofCode(userId);
      h.beforeLink.mockImplementationOnce(async () => {
        await sendProof();
      });

      await expect(decide('approve')).resolves.toEqual({
        outcome: 'in_progress',
      });
      expect((await claim())?.proofSentAt).toBeTruthy();
      await expect(decide('approve')).resolves.toMatchObject({
        outcome: 'decided',
      });
    });

    it('asks for more proof without deciding anything', async () => {
      await issueArtistProofCode(userId);
      await expect(requestMoreProof(profileId)).resolves.toBe(false);
      await sendProof();
      const old = (await claim())?.proofCode ?? '';

      await expect(requestMoreProof(profileId)).resolves.toBe(true);

      const record = await claim();
      expect(record?.status).toBe('pending_verification');
      expect(record?.proofCode).not.toBe(old);
      expect(record?.proofSentAt).toBeUndefined();
      expect((await readArtistProof(userId))?.stage).toBe('more_proof_needed');
      const waiting = await card();
      expect(waiting?.status).toBe('pending');
      expect(waiting?.body).toContain('We asked for more proof');
      expect(cardAwaitsProofReview(waiting?.body ?? '')).toBe(false);
      expect(h.refund).not.toHaveBeenCalled();

      await expect(
        sendArtistProof(userId, { code: old, place: 'x_bio' })
      ).resolves.toBe(false);
      await expect(sendProof()).resolves.toBe(true);
      expect(cardAwaitsProofReview((await card())?.body ?? '')).toBe(true);
    });

    it('leaves a decided claim and its card alone', async () => {
      await issueArtistProofCode(userId);
      const code = (await claim())?.proofCode ?? '';
      await decide('reject');
      const decided = await card();
      await expect(
        sendArtistProof(userId, { code, place: 'x_bio' })
      ).resolves.toBe(false);
      await expect(issueArtistProofCode(userId)).resolves.toBe(false);
      expect(await card()).toEqual(decided);
      expect((await readArtistProof(userId))?.stage).toBe('not_confirmed');
    });

    it('never shows or changes a claim for another account', async () => {
      const [other] = await h.db
        .insert(users)
        .values({ email: 'other@example.test', userStatus: 'active' })
        .returning({ id: users.id });
      await expect(readArtistProof(other!.id)).resolves.toBeNull();
      await expect(issueArtistProofCode(other!.id)).resolves.toBe(false);
      expect((await claim())?.proofCodeIssuedAt).toBeUndefined();
    });
  });
});
