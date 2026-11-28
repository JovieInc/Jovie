// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { testAccountGrants } from '@/lib/db/schema/test-account-grants';
import { runTestAccountGrantCommand } from './test-account-grant-command';
import {
  releaseTestAccountFixture,
  revokeEndedTestAccountGrants,
} from './test-account-grant-revoke';
import {
  CHAT_HEALTH_SEED_RELEASE,
  CRAWL_SEED_CHAT,
  grantTestAccountFixture,
  TEST_ACCOUNT_GRANT_FIXTURES,
} from './test-account-grants';

/**
 * Proof tests for B13 (Tim, 2026-11-28): agents may seed three test
 * accounts on production, time-boxed, with no lasting admin. Real
 * PostgreSQL with the production migrations; no production database.
 */

let client: PGlite;
let database: ReturnType<typeof drizzle>;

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
    'TRUNCATE test_account_grants, chat_conversations, discog_releases, user_profile_claims, creator_profiles, users CASCADE'
  );
});

const HOUR_MS = 60 * 60 * 1000;
const db = () => database as never;
const ADMIN_EMAIL = TEST_ACCOUNT_GRANT_FIXTURES['admin-readback'].email;
const CHAT_EMAIL = TEST_ACCOUNT_GRANT_FIXTURES['chat-health-merch'].email;
const CRAWL_EMAIL = TEST_ACCOUNT_GRANT_FIXTURES['crawl-chat'].email;

let seq = 0;
async function seedUser(
  email: string,
  options: {
    isAdmin?: boolean;
    plan?: string;
    subscriptionId?: string;
    accountClass?: 'internal' | null;
    profile?: boolean;
  } = {}
) {
  seq += 1;
  const [user] = await database
    .insert(users)
    .values({
      clerkId: `grant-${seq}`,
      email,
      userStatus: 'active',
      isAdmin: options.isAdmin ?? false,
      plan: options.plan ?? 'free',
      stripeSubscriptionId: options.subscriptionId ?? null,
      accountClass:
        options.accountClass === undefined ? 'internal' : options.accountClass,
    } as never)
    .returning({ id: users.id });
  let profileId: string | null = null;
  if (options.profile !== false) {
    const [profile] = await database
      .insert(creatorProfiles)
      .values({
        userId: user!.id,
        creatorType: 'artist',
        username: `grant${seq}`,
        usernameNormalized: `grant${seq}`,
      } as never)
      .returning({ id: creatorProfiles.id });
    profileId = profile!.id;
    await database.insert(userProfileClaims).values({
      userId: user!.id,
      creatorProfileId: profileId,
      role: 'owner',
    } as never);
    await database
      .update(users)
      .set({ activeProfileId: profileId })
      .where(eq(users.id, user!.id));
  }
  return { userId: user!.id, profileId };
}

async function readUser(userId: string) {
  const [row] = await database
    .select({
      isAdmin: users.isAdmin,
      effectiveAdmin: effectiveIsAdmin,
      adminExpiresAt: users.adminExpiresAt,
      plan: users.plan,
      trialEndsAt: users.trialEndsAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  return row!;
}

async function grant(
  fixture: string,
  options: { now?: Date; ttlHours?: number } = {}
) {
  return grantTestAccountFixture(db(), {
    fixture,
    owner: 'ovie',
    runId: 'run-1',
    ...options,
  });
}

describe('admin grant', () => {
  it('makes the admin test account an admin only until the grant ends', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL);
    const now = new Date();
    const result = await grant('admin-readback', { now, ttlHours: 2 });
    expect(result).toMatchObject({ ok: true, kinds: ['admin'] });

    const during = await readUser(userId);
    expect(during.isAdmin).toBe(true);
    expect(during.effectiveAdmin).toBe(true);
    expect(during.adminExpiresAt?.getTime()).toBe(now.getTime() + 2 * HOUR_MS);
  });

  it('stops counting as admin the moment it ends, before any cleanup runs', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL);
    await grant('admin-readback');
    await database
      .update(users)
      .set({ adminExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(users.id, userId));

    const after = await readUser(userId);
    expect(after.isAdmin).toBe(true);
    expect(after.effectiveAdmin).toBe(false);
  });

  it('cleanup clears the role once the grant has ended', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL);
    const now = new Date();
    await grant('admin-readback', { now, ttlHours: 1 });

    const early = await revokeEndedTestAccountGrants(db(), now);
    expect(early.revoked).toBe(0);
    expect((await readUser(userId)).isAdmin).toBe(true);

    const report = await revokeEndedTestAccountGrants(
      db(),
      new Date(now.getTime() + HOUR_MS)
    );
    expect(report).toEqual({ revoked: 1, byKind: { admin: 1 } });
    const after = await readUser(userId);
    expect(after).toMatchObject({ isAdmin: false, adminExpiresAt: null });
  });

  it('refuses to time-box a permanent admin and leaves the role alone', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL, { isAdmin: true });
    expect(await grant('admin-readback')).toEqual({
      ok: false,
      reason: 'permanent_admin',
    });
    const after = await readUser(userId);
    expect(after).toMatchObject({
      isAdmin: true,
      effectiveAdmin: true,
      adminExpiresAt: null,
    });
    expect(await database.select().from(testAccountGrants)).toHaveLength(0);
  });

  it('never reads a real admin as expired', async () => {
    const { userId } = await seedUser('founder@example.com', {
      isAdmin: true,
      accountClass: null,
    });
    await revokeEndedTestAccountGrants(db(), new Date(Date.now() + 1e10));
    expect(await readUser(userId)).toMatchObject({
      isAdmin: true,
      effectiveAdmin: true,
    });
  });
});

describe('chat-health merch grant', () => {
  it('gives a trial plan that ends with the grant, and one seeded release', async () => {
    const { userId, profileId } = await seedUser(CHAT_EMAIL);
    const now = new Date('2026-11-28T12:00:00Z');
    const result = await grant('chat-health-merch', { now, ttlHours: 168 });
    expect(result).toMatchObject({
      ok: true,
      kinds: ['merch_plan', 'seed_release'],
    });

    const user = await readUser(userId);
    expect(user.plan).toBe('trial');
    expect(user.trialEndsAt?.getTime()).toBe(now.getTime() + 168 * HOUR_MS);
    const releases = await database.select().from(discogReleases);
    expect(releases).toHaveLength(1);
    expect(releases[0]).toMatchObject({
      id: CHAT_HEALTH_SEED_RELEASE.id,
      creatorProfileId: profileId,
      deletedAt: null,
    });
  });

  it('cleanup ends the plan and removes the release after the grant ends', async () => {
    const { userId } = await seedUser(CHAT_EMAIL);
    const now = new Date('2026-11-28T12:00:00Z');
    await grant('chat-health-merch', { now, ttlHours: 24 });

    const report = await revokeEndedTestAccountGrants(
      db(),
      new Date(now.getTime() + 24 * HOUR_MS)
    );
    expect(report).toEqual({
      revoked: 2,
      byKind: { merch_plan: 1, seed_release: 1 },
    });
    expect(await readUser(userId)).toMatchObject({
      plan: 'free',
      trialEndsAt: null,
    });
    const [release] = await database.select().from(discogReleases);
    expect(release!.deletedAt).not.toBeNull();
  });

  it('refuses a billed account and writes nothing', async () => {
    const { userId } = await seedUser(CHAT_EMAIL, {
      plan: 'pro',
      subscriptionId: 'sub_real',
    });
    expect(await grant('chat-health-merch')).toEqual({
      ok: false,
      reason: 'billed_account',
    });
    expect((await readUser(userId)).plan).toBe('pro');
    expect(await database.select().from(discogReleases)).toHaveLength(0);
    expect(await database.select().from(testAccountGrants)).toHaveLength(0);
  });

  it('refuses a fixture with no owned profile', async () => {
    await seedUser(CHAT_EMAIL, { profile: false });
    expect(await grant('chat-health-merch')).toEqual({
      ok: false,
      reason: 'fixture_has_no_profile',
    });
    expect(await database.select().from(testAccountGrants)).toHaveLength(0);
  });

  it('refuses to take over the seed release id from another profile', async () => {
    const other = await seedUser('someone@example.com', { accountClass: null });
    await database.insert(discogReleases).values({
      id: CHAT_HEALTH_SEED_RELEASE.id,
      creatorProfileId: other.profileId,
      title: 'Theirs',
      slug: 'theirs',
    } as never);
    await seedUser(CHAT_EMAIL);
    await expect(grant('chat-health-merch')).rejects.toThrow(
      /belongs elsewhere/
    );
  });
});

describe('crawl chat grant', () => {
  it('seeds one chat and cleanup removes it after the grant ends', async () => {
    const { userId } = await seedUser(CRAWL_EMAIL);
    const now = new Date('2026-11-28T12:00:00Z');
    expect(await grant('crawl-chat', { now })).toMatchObject({
      ok: true,
      kinds: ['seed_chat'],
    });
    const [conversation] = await database.select().from(chatConversations);
    expect(conversation).toMatchObject({
      id: CRAWL_SEED_CHAT.conversationId,
      userId,
    });
    expect(await database.select().from(chatMessages)).toHaveLength(2);

    await revokeEndedTestAccountGrants(
      db(),
      new Date(now.getTime() + 24 * HOUR_MS)
    );
    expect(await database.select().from(chatConversations)).toHaveLength(0);
    expect(await database.select().from(chatMessages)).toHaveLength(0);
  });

  it('never deletes another user’s chat', async () => {
    const other = await seedUser('someone@example.com', { accountClass: null });
    await database.insert(chatConversations).values({
      userId: other.userId,
      title: 'Their chat',
    } as never);
    await seedUser(CRAWL_EMAIL);
    const now = new Date('2026-11-28T12:00:00Z');
    await grant('crawl-chat', { now });
    await revokeEndedTestAccountGrants(
      db(),
      new Date(now.getTime() + 25 * HOUR_MS)
    );
    const left = await database.select().from(chatConversations);
    expect(left).toHaveLength(1);
    expect(left[0]!.userId).toBe(other.userId);
  });
});

describe('grant bookkeeping', () => {
  it('tags each grant with owner, run and end time, one open grant per kind', async () => {
    await seedUser(CRAWL_EMAIL);
    const now = new Date('2026-11-28T12:00:00Z');
    await grant('crawl-chat', { now, ttlHours: 1 });
    await grantTestAccountFixture(db(), {
      fixture: 'crawl-chat',
      owner: 'crawl',
      runId: 'run-2',
      ttlHours: 48,
      now: new Date(now.getTime() + HOUR_MS / 2),
    });
    const rows = await database.select().from(testAccountGrants);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'seed_chat',
      email: CRAWL_EMAIL,
      owner: 'crawl',
      runId: 'run-2',
      revokedAt: null,
    });
    expect(rows[0]!.expiresAt.getTime()).toBe(
      now.getTime() + HOUR_MS / 2 + 48 * HOUR_MS
    );
  });

  it('acts only on the fixture address and ignores any address a caller adds', async () => {
    const customer = await seedUser('fan@example.com', { accountClass: null });
    await seedUser(ADMIN_EMAIL);
    await grantTestAccountFixture(db(), {
      fixture: 'admin-readback',
      owner: 'ovie',
      runId: 'run-1',
      email: 'fan@example.com',
    } as never);
    expect(await readUser(customer.userId)).toMatchObject({
      isAdmin: false,
      plan: 'free',
    });
  });

  it('rejects unknown fixtures, bad owners and over-long time boxes', async () => {
    await seedUser(ADMIN_EMAIL);
    for (const input of [
      { fixture: 'customer', owner: 'ovie', runId: 'r', ttlHours: 1 },
      { fixture: 'admin-readback', owner: 'Bad Owner', runId: 'r' },
      { fixture: 'admin-readback', owner: 'ovie', runId: 'r', ttlHours: 169 },
      { fixture: 'admin-readback', owner: 'ovie', runId: 'r', ttlHours: 0 },
    ]) {
      expect(await grantTestAccountFixture(db(), input)).toEqual({
        ok: false,
        reason: 'invalid_input',
      });
    }
    expect(await database.select().from(testAccountGrants)).toHaveLength(0);
  });

  it('reports a missing fixture and writes nothing', async () => {
    expect(await grant('admin-readback')).toEqual({
      ok: false,
      reason: 'fixture_missing',
    });
  });

  it('an early release ends the grant now, and cleanup then clears it', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL);
    const now = new Date();
    await grant('admin-readback', { now, ttlHours: 24 });
    const later = new Date(now.getTime() + HOUR_MS);
    expect(
      await releaseTestAccountFixture(db(), {
        fixture: 'admin-readback',
        now: later,
      })
    ).toEqual({ ok: true, released: 1 });
    await revokeEndedTestAccountGrants(db(), later);
    expect(await readUser(userId)).toMatchObject({ isAdmin: false });
  });
});

describe('grant command (the workflow entry point)', () => {
  it('grants, lists, then releases and clears the admin grant', async () => {
    const { userId } = await seedUser(ADMIN_EMAIL);
    const now = new Date();
    const granted = await runTestAccountGrantCommand(db(), {
      command: 'grant',
      fixture: 'admin-readback',
      owner: 'ovie',
      run: 'run-7',
      ttlHours: '2',
      now,
    });
    expect(granted.ok).toBe(true);
    expect(granted.receipt.schema).toBe('jovie.test-account-grant-receipt/v1');

    const status = await runTestAccountGrantCommand(db(), {
      command: 'status',
      now,
    });
    expect(status.receipt.open).toEqual([
      expect.objectContaining({ kind: 'admin', owner: 'ovie', runId: 'run-7' }),
    ]);

    const released = await runTestAccountGrantCommand(db(), {
      command: 'release',
      fixture: 'admin-readback',
      now: new Date(now.getTime() + HOUR_MS),
    });
    expect(released.ok).toBe(true);
    expect(await readUser(userId)).toMatchObject({
      isAdmin: false,
      effectiveAdmin: false,
    });
    const after = await runTestAccountGrantCommand(db(), { command: 'status' });
    expect(after.receipt.open).toEqual([]);
  });

  it('fails closed on an unknown command or a non-numeric time box', async () => {
    await seedUser(ADMIN_EMAIL);
    expect(
      (await runTestAccountGrantCommand(db(), { command: 'delete' })).ok
    ).toBe(false);
    const bad = await runTestAccountGrantCommand(db(), {
      command: 'grant',
      fixture: 'admin-readback',
      owner: 'ovie',
      run: 'run-1',
      ttlHours: 'forever',
    });
    expect(bad.ok).toBe(false);
    const rows = await database.select().from(testAccountGrants);
    expect(rows).toEqual([]);
  });
});
