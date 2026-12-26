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

/** What the reviewer hears while a claim waits, on real SQL. */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  refill: vi.fn(),
  slack: vi.fn(),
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
vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: h.slack,
}));

import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  issueArtistProofCode,
  requestMoreProof,
  sendArtistProof,
} from './artist-proof.server';
import { remindClaimProofReviews } from './claim-proof-reminder.server';
import {
  buildClaimVerificationRequest,
  readClaimVerification,
} from './claim-verification';
import {
  decideClaimVerification,
  fileClaimVerificationCard,
} from './claim-verification-review.server';

const admitted = buildClaimVerificationRequest({
  spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
  artistName: 'Mid Artist',
  reach: 3_200,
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
const decide = (decision: 'approve' | 'reject') =>
  decideClaimVerification({ profileId, decision, decidedBy: 'tim@jov.ie' });

describe('claim review reminders', () => {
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
  afterAll(async () => {
    vi.useRealTimers();
    await h.client.close();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-21T08:00:00.000Z'),
    });
    h.slack.mockResolvedValue({ status: 'sent' });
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

  const sendProof = async (place: 'spotify_bio' | 'x_bio' = 'spotify_bio') =>
    sendArtistProof(userId, {
      code: (await claim())?.proofCode ?? '',
      place,
    });

  it('reminds the reviewer once, before the 24 hours are up', async () => {
    const at = (hours: number) =>
      new Date(Date.parse(proofSentAt ?? '') + hours * 3_600_000);
    await issueArtistProofCode(userId);
    await expect(
      remindClaimProofReviews(new Date('2030-01-01T00:00:00.000Z'))
    ).resolves.toEqual({ reminded: 0 });
    await sendProof();
    const proofSentAt = (await claim())?.proofSentAt;

    await expect(remindClaimProofReviews(at(17))).resolves.toEqual({
      reminded: 0,
    });
    h.slack.mockResolvedValueOnce({ status: 'error', error: 'down' });
    await expect(remindClaimProofReviews(at(18))).rejects.toThrow('down');
    await expect(remindClaimProofReviews(at(19))).resolves.toEqual({
      reminded: 1,
    });
    await expect(remindClaimProofReviews(at(23))).resolves.toEqual({
      reminded: 0,
    });
    expect(h.slack).toHaveBeenLastCalledWith({
      text: expect.stringContaining('Decide by'),
    });
    expect((await claim())?.status).toBe('pending_verification');
    await expect(decide('approve')).resolves.toMatchObject({
      outcome: 'decided',
    });
  });

  it.each(['rejected', 'unsent'])(
    'finishes the pass before alerting on a %s send',
    async failure => {
      await issueArtistProofCode(userId);
      await sendProof();
      const record = await claim();
      await h.db.insert(creatorProfiles).values({
        creatorType: 'artist',
        username: 'another',
        usernameNormalized: 'another',
        isPublic: false,
        settings: { claimVerification: record },
      });
      h.slack.mockClear();
      if (failure === 'rejected')
        h.slack.mockRejectedValueOnce(new Error('down'));
      else h.slack.mockResolvedValueOnce({ status: 'error', error: 'down' });
      const late = new Date('2026-12-23T08:00:00Z');
      await expect(remindClaimProofReviews(late)).rejects.toThrow('down');
      expect(h.slack).toHaveBeenCalledTimes(2);
      const failed = h.slack.mock.calls[0]?.[0].text;
      await expect(remindClaimProofReviews(late)).resolves.toEqual({
        reminded: 1,
      });
      expect(h.slack).toHaveBeenLastCalledWith({ text: failed });
      await expect(remindClaimProofReviews(late)).resolves.toEqual({
        reminded: 0,
      });
    }
  );

  it('says when the review is already late', async () => {
    await issueArtistProofCode(userId);
    await sendProof();
    await remindClaimProofReviews(new Date(Date.now() + 25 * 3_600_000));
    expect(h.slack.mock.calls.at(-1)?.[0].text).toMatch(
      /^The review for @\S+ was due .+ Pacific\. Review it now: https:/u
    );
  });

  it('sends no reminder after a decision or a request for new proof', async () => {
    const late = new Date(Date.now() + 25 * 3_600_000);
    h.slack.mockClear();
    await issueArtistProofCode(userId);
    await sendProof();
    await requestMoreProof(profileId);
    await expect(remindClaimProofReviews(late)).resolves.toEqual({
      reminded: 0,
    });
    await sendProof();
    await decide('reject');
    await expect(remindClaimProofReviews(late)).resolves.toEqual({
      reminded: 0,
    });
    expect(h.slack).not.toHaveBeenCalled();
  });
});
