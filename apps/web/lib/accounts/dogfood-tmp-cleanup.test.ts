// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { users } from '@/lib/db/schema/auth';
import { baSessions, baUsers } from '@/lib/db/schema/better-auth';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { FOUNDER_REVIEW_SOURCE } from '@/lib/founder-review/contract';
import { FOUNDER_EMAIL_DOMAIN } from '@/lib/utils/email';
import { newDogfoodWalkEmail } from './dogfood-account';
import {
  type DogfoodTmpCleanupDb,
  type LeasedClaimCard,
  runDogfoodTmpCleanup,
} from './dogfood-tmp-cleanup';

let client: PGlite;
let database: ReturnType<typeof drizzle>;

// Real PostgreSQL with the production migrations; no production DB.
beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  database = drizzle(client);
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec(
    'TRUNCATE ba_sessions, ba_accounts, ba_users, creator_profiles, users, test_account_leases CASCADE'
  );
});

const now = new Date('2026-11-20T12:00:00Z');
const daysAgo = (days: number) =>
  new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
const at = (local: string) => `${local}@${FOUNDER_EMAIL_DOMAIN}`;

const cleanupDb: () => DogfoodTmpCleanupDb = () => ({
  atomic: fn => database.transaction(tx => fn(tx as never)),
});

let seq = 0;
async function seed(
  email: string,
  options: {
    ageDays: number;
    accountClass?: 'internal' | null;
    subscriptionId?: string;
  }
) {
  seq += 1;
  const baId = `ba-${seq}`;
  await database.insert(baUsers).values({
    id: baId,
    name: 'Walk',
    email: `${seq}-${email}`,
    emailVerified: true,
  });
  await database.insert(baSessions).values({
    id: `s-${seq}`,
    userId: baId,
    token: `token-${seq}`,
    expiresAt: daysAgo(-30),
  } as never);
  const [user] = await database
    .insert(users)
    .values({
      clerkId: `ba:${baId}`,
      betterAuthUserId: baId,
      email,
      userStatus: 'active',
      accountClass:
        options.accountClass === undefined ? 'internal' : options.accountClass,
      stripeSubscriptionId: options.subscriptionId ?? null,
      createdAt: daysAgo(options.ageDays),
    } as never)
    .returning({ id: users.id });
  await database.insert(creatorProfiles).values({
    userId: user!.id,
    creatorType: 'artist',
    username: `walk${seq}`,
    usernameNormalized: `walk${seq}`,
  } as never);
  return { id: user!.id, baId };
}

async function state(id: string, baId: string) {
  const user = await client.query<{
    email: string | null;
    deleted_at: Date | null;
    user_status: string;
  }>('SELECT email, deleted_at, user_status FROM users WHERE id = $1', [id]);
  const profiles = await client.query(
    'SELECT id FROM creator_profiles WHERE user_id = $1',
    [id]
  );
  const ba = await client.query('SELECT id FROM ba_users WHERE id = $1', [
    baId,
  ]);
  const sessions = await client.query(
    'SELECT id FROM ba_sessions WHERE user_id = $1',
    [baId]
  );
  return {
    deleted: user.rows[0]?.deleted_at != null,
    email: user.rows[0]?.email ?? null,
    status: user.rows[0]?.user_status,
    profiles: profiles.rows.length,
    identity: ba.rows.length,
    sessions: sessions.rows.length,
  };
}

const KEPT = { deleted: false, profiles: 1, identity: 1, sessions: 1 };

describe('runDogfoodTmpCleanup against PostgreSQL', () => {
  it('dry run reports expired tmp accounts and writes nothing', async () => {
    const expired = await seed(at('t+dogfood-tmp-run1'), { ageDays: 8 });
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: false,
      now,
    });
    expect(report).toMatchObject({
      mode: 'dry-run',
      matched: 1,
      removed: 0,
      sample: ['tmp-run1'],
    });
    expect(JSON.stringify(report)).not.toContain(FOUNDER_EMAIL_DOMAIN);
    expect(await state(expired.id, expired.baId)).toMatchObject(KEPT);
  });

  it('removes only expired, internal-marked tmp accounts and their data', async () => {
    const expired = await seed(at('t+dogfood-tmp-run1'), { ageDays: 8 });
    const fresh = await seed(at('t+dogfood-tmp-run2'), { ageDays: 6 });
    const longLived = await seed(at('t+dogfood'), { ageDays: 400 });
    const named = await seed(at('t+dogfood-studio'), { ageDays: 400 });
    const unmarked = await seed(at('t+dogfood-tmp-run3'), {
      ageDays: 8,
      accountClass: null,
    });
    const lookalike = await seed('t+dogfood-tmp-run4@gmail.com', {
      ageDays: 8,
    });
    const subdomain = await seed(
      `t+dogfood-tmp-run5@sub.${FOUNDER_EMAIL_DOMAIN}`,
      { ageDays: 8 }
    );
    const billed = await seed(at('t+dogfood-tmp-run6'), {
      ageDays: 8,
      subscriptionId: 'sub_test_walk',
    });

    const afterRemoval = vi.fn(async (_handles: readonly string[]) => {});
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      now,
      afterRemoval,
    });
    expect(afterRemoval).toHaveBeenCalledTimes(1);
    expect(afterRemoval.mock.calls[0]?.[0]).toEqual([
      expect.stringMatching(/^walk\d+$/),
    ]);
    expect(report).toMatchObject({
      mode: 'apply',
      matched: 1,
      removed: 1,
      skippedBilling: 1,
    });

    expect(await state(expired.id, expired.baId)).toEqual({
      deleted: true,
      email: null,
      status: 'banned',
      profiles: 0,
      identity: 0,
      sessions: 0,
    });
    for (const kept of [
      fresh,
      longLived,
      named,
      unmarked,
      lookalike,
      subdomain,
      billed,
    ]) {
      expect(await state(kept.id, kept.baId)).toMatchObject(KEPT);
    }

    // Idempotent: a second run finds nothing left to remove.
    const again = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      now,
      afterRemoval,
    });
    expect(again).toMatchObject({ matched: 0, removed: 0 });
    expect(afterRemoval).toHaveBeenCalledTimes(1);
  }, 60_000);
});

describe('runDogfoodTmpCleanup uploads guard', () => {
  it('skips an expired tmp account that holds founder-review uploads', async () => {
    const withUploads = await seed(at('t+dogfood-tmp-up1'), { ageDays: 8 });
    const plain = await seed(at('t+dogfood-tmp-up2'), { ageDays: 8 });
    // Another account's founder-review row must not shield `plain`.
    await database.insert(feedbackItems).values({
      userId: withUploads.id,
      source: FOUNDER_REVIEW_SOURCE,
      message: 'walk upload',
    } as never);

    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      now,
    });
    expect(report).toMatchObject({ matched: 1, removed: 1, skippedUploads: 1 });
    expect(await state(withUploads.id, withUploads.baId)).toMatchObject(KEPT);
    expect(await state(plain.id, plain.baId)).toMatchObject({ deleted: true });
  }, 60_000);
});

describe('newDogfoodWalkEmail', () => {
  it('mints a unique ephemeral dogfood address per walk', () => {
    const a = newDogfoodWalkEmail(undefined, now);
    const b = newDogfoodWalkEmail(undefined, now);
    expect(a).not.toBe(b);
    expect(a).toMatch(
      new RegExp(
        `^t\\+dogfood-tmp-20261120-[0-9a-f]{10}@${FOUNDER_EMAIL_DOMAIN.replace('.', '\\.')}$`
      )
    );
  });

  it('uses a given walk id and rejects unsafe ones', () => {
    expect(newDogfoodWalkEmail('walk-2026-11-09')).toBe(
      at('t+dogfood-tmp-walk-2026-11-09')
    );
    for (const bad of ['', 'a b', 'x@evil.com', 'a+b', `${'a'.repeat(37)}`]) {
      expect(() => newDogfoodWalkEmail(bad)).toThrow(TypeError);
    }
  });
});

describe('prodcert-run family against PostgreSQL', () => {
  const run = (id: string) => `browse-ready+synthetic-prodcert-${id}@jov.ie`;

  it('removes only expired per-run users and never the fixed canaries', async () => {
    const old = await seed(run('450005871301'), { ageDays: 3 });
    const fresh = await seed(run('450005871302'), { ageDays: 1 });
    const claim = await seed('browse-ready+synthetic-prodcert-claim@jov.ie', {
      ageDays: 30,
    });
    const returning = await seed('browse-ready+clerk_test@jov.ie', {
      ageDays: 30,
    });
    const paying = await seed(run('450005871303'), {
      ageDays: 3,
      subscriptionId: 'sub_test',
    });

    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'prodcert-run',
      now,
    });

    expect(report).toMatchObject({
      mode: 'apply',
      removed: 1,
      skippedBilling: 1,
    });
    expect(report.sample).toEqual(['run-450005871301']);
    expect(await state(old.id, old.baId)).toMatchObject({
      deleted: true,
      profiles: 0,
      identity: 0,
      sessions: 0,
    });
    for (const kept of [fresh, claim, returning, paying]) {
      expect(await state(kept.id, kept.baId)).toMatchObject(KEPT);
    }
  });

  it('dry run counts without writing, and the tmp family ignores them', async () => {
    const old = await seed(run('450005871304'), { ageDays: 5 });
    const dry = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: false,
      family: 'prodcert-run',
      now,
    });
    expect(dry).toMatchObject({ mode: 'dry-run', matched: 1, removed: 0 });
    const tmp = await runDogfoodTmpCleanup(cleanupDb(), { apply: true, now });
    expect(tmp.candidates).toBe(0);
    expect(await state(old.id, old.baId)).toMatchObject(KEPT);
  });

  it('leaves launch-pass walk accounts to their separate retention policy', async () => {
    const retainedEmail = run('laaaaaaaaaaaaaaaaaaaa');
    const cleanupEmail = run('lbbbbbbbbbbbbbbbbbbbb');
    const retained = await seed(retainedEmail, { ageDays: 3 });
    const removed = await seed(cleanupEmail, { ageDays: 3 });
    await client.query(
      `insert into test_account_leases (email, owner, run_id, purpose, release_token_hash, created_at, expires_at)
       values ($1, 'launch-pass', 'walk-1', 'walk', 'test-only', $3, $4),
              ($2, 'other-agent', 'walk-2', 'walk', 'test-only', $3, $4)`,
      [retainedEmail, cleanupEmail, daysAgo(4), daysAgo(2)]
    );
    await expect(
      runDogfoodTmpCleanup(cleanupDb(), { apply: true, family: 'leased', now })
    ).resolves.toMatchObject({ matched: 1, removed: 1, leasesClosed: 1 });
    expect(await state(retained.id, retained.baId)).toMatchObject(KEPT);
    expect(await state(removed.id, removed.baId)).toMatchObject({
      deleted: true,
    });
    expect(
      (
        await client.query(
          'select closed_at from test_account_leases where email = $1',
          [retainedEmail]
        )
      ).rows
    ).toEqual([{ closed_at: null }]);
  });
});

describe('leased accounts with an open artist claim card', () => {
  const run = (id: string) => `browse-ready+synthetic-prodcert-${id}@jov.ie`;

  async function lease(email: string, expiresAt = daysAgo(1)) {
    await client.query(
      `insert into test_account_leases (email, owner, run_id, purpose, release_token_hash, created_at, expires_at)
       values ($1, 'signup-admission', 'signup-1', 'walk', 'test-only', $2, $3)`,
      [email, daysAgo(4), expiresAt]
    );
  }

  async function claim(userId: string, reopenCount?: number) {
    const record = buildClaimVerificationRequest({
      spotifyArtistId: '4gzpq5DPGxSnKTe4SA8HAU',
      artistName: 'Test Artist',
      reach: 1200,
      paid: false,
      proofOnly: true,
      now: daysAgo(3),
    });
    const { rows } = await client.query<{ id: string }>(
      'update creator_profiles set settings = $2 where user_id = $1 returning id',
      [
        userId,
        JSON.stringify(
          withClaimVerification(
            {},
            reopenCount === undefined ? record : { ...record, reopenCount }
          )
        ),
      ]
    );
    return rows[0]!.id;
  }

  const sweep = (closeClaimCard?: (card: LeasedClaimCard) => Promise<void>) =>
    runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'leased',
      now,
      closeClaimCard,
    });

  it('closes the current card while the profile still exists, then removes the account', async () => {
    const user = await seed(run('lcard000001'), { ageDays: 3 });
    await lease(run('lcard000001'));
    const profileId = await claim(user.id, 2);
    const closeClaimCard = vi.fn(async () => {
      expect(await state(user.id, user.baId)).toMatchObject(KEPT);
    });
    expect(await sweep(closeClaimCard)).toMatchObject({
      removed: 1,
      leasesClosed: 1,
      skippedOpenClaimCard: 0,
    });
    expect(closeClaimCard.mock.calls).toEqual([
      [{ profileId, reopenCount: 2 }],
    ]);
    expect(await state(user.id, user.baId)).toMatchObject({
      deleted: true,
      profiles: 0,
    });
  });

  it('keeps only the account whose card did not close, and removes it on the next run', async () => {
    const stuck = await seed(run('lcard000002'), { ageDays: 3 });
    const other = await seed(run('lcard000003'), { ageDays: 3 });
    await lease(run('lcard000002'));
    await lease(run('lcard000003'));
    const stuckProfile = await claim(stuck.id);
    await claim(other.id);
    const failing = vi.fn(async (card: LeasedClaimCard) => {
      if (card.profileId === stuckProfile) throw new Error('store down');
    });
    expect(await sweep(failing)).toMatchObject({
      removed: 1,
      leasesClosed: 1,
      skippedOpenClaimCard: 1,
    });
    expect(await state(stuck.id, stuck.baId)).toMatchObject(KEPT);
    expect(await state(other.id, other.baId)).toMatchObject({ deleted: true });

    expect(await sweep(async () => {})).toMatchObject({
      removed: 1,
      leasesClosed: 1,
      skippedOpenClaimCard: 0,
    });
    expect(await state(stuck.id, stuck.baId)).toMatchObject({ deleted: true });
  });

  it('keeps an account with a claim when nothing can close its card', async () => {
    const user = await seed(run('lcard000004'), { ageDays: 3 });
    await lease(run('lcard000004'));
    await claim(user.id);
    expect(await sweep()).toMatchObject({
      removed: 0,
      skippedOpenClaimCard: 1,
    });
    expect(await state(user.id, user.baId)).toMatchObject(KEPT);
  });

  it('removes an account that never claimed an artist without touching a card', async () => {
    const user = await seed(run('lcard000005'), { ageDays: 3 });
    await lease(run('lcard000005'));
    const closeClaimCard = vi.fn(async () => {});
    expect(await sweep(closeClaimCard)).toMatchObject({ removed: 1 });
    expect(closeClaimCard).not.toHaveBeenCalled();
    expect(await state(user.id, user.baId)).toMatchObject({ deleted: true });
  });

  it("never touches a real artist's card, or one on an account it keeps", async () => {
    const artist = await seed('artist@example.com', {
      ageDays: 30,
      accountClass: null,
    });
    // Even a lease on the exact address does not make it a test account.
    await lease('artist@example.com');
    const internal = await seed(at('someone'), { ageDays: 30 });
    const unleased = await seed(run('lcard000006'), { ageDays: 3 });
    const running = await seed(run('lcard000007'), { ageDays: 3 });
    await lease(run('lcard000007'), daysAgo(-1));
    const paying = await seed(run('lcard000008'), {
      ageDays: 3,
      subscriptionId: 'sub_test',
    });
    await lease(run('lcard000008'));
    const kept = [artist, internal, unleased, running, paying];
    for (const account of kept) await claim(account.id);

    const closeClaimCard = vi.fn(async () => {});
    expect(await sweep(closeClaimCard)).toMatchObject({
      removed: 0,
      skippedBilling: 1,
      skippedOpenClaimCard: 0,
    });
    expect(closeClaimCard).not.toHaveBeenCalled();
    for (const account of kept) {
      expect(await state(account.id, account.baId)).toMatchObject(KEPT);
    }
  });

  it('closes no card on a dry run', async () => {
    const user = await seed(run('lcard000009'), { ageDays: 3 });
    await lease(run('lcard000009'));
    await claim(user.id);
    const closeClaimCard = vi.fn(async () => {});
    await runDogfoodTmpCleanup(cleanupDb(), {
      apply: false,
      family: 'leased',
      now,
      closeClaimCard,
    });
    expect(closeClaimCard).not.toHaveBeenCalled();
    expect(await state(user.id, user.baId)).toMatchObject(KEPT);
  });
});
