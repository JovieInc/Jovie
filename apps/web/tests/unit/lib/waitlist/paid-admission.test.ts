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
 * Real PostgreSQL (PGlite) with the production migrations: what a buyer who
 * was still on the waitlist can do next is decided by three tables together,
 * so a mocked write cannot show that they are let in.
 */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  invalidate: vi.fn(),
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
vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: h.invalidate,
}));

import { users } from '@/lib/db/schema/auth';
import { chatConversations } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { waitlistAuditLogs, waitlistEntries } from '@/lib/db/schema/waitlist';
import { findUnfinishedOnboardingConversation } from '@/lib/onboarding/finished-interview.server';
import { admitPaidUser } from '@/lib/waitlist/paid-admission';
import { markWaitlistSignedUpInTx } from '@/lib/waitlist/signup';

const EMAIL = 'buyer@example.test';

async function seedBuyer(
  userStatus: typeof users.$inferInsert.userStatus,
  entryStatus: typeof waitlistEntries.$inferInsert.status = 'waitlisted'
) {
  const [entry] = await h.db
    .insert(waitlistEntries)
    .values({
      email: EMAIL,
      emailNormalized: EMAIL,
      fullName: 'Buyer',
      primarySocialUrl: 'https://open.spotify.com/artist/a',
      primarySocialPlatform: 'spotify',
      primarySocialUrlNormalized: 'https://open.spotify.com/artist/a',
      status: entryStatus,
    })
    .returning({ id: waitlistEntries.id });
  const [user] = await h.db
    .insert(users)
    .values({ email: EMAIL, userStatus, waitlistEntryId: entry?.id })
    .returning({ id: users.id });
  if (!entry || !user) throw new Error('seed failed');
  return { userId: user.id, entryId: entry.id };
}

const readUser = async (id: string) =>
  (await h.db.select().from(users).where(eq(users.id, id)))[0];
const readEntry = async (id: string) =>
  (
    await h.db.select().from(waitlistEntries).where(eq(waitlistEntries.id, id))
  )[0];

describe('an artist who pays while on the waitlist', () => {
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
    h.invalidate.mockReset().mockResolvedValue(undefined);
    await h.client.exec(
      'TRUNCATE waitlist_audit_logs, chat_conversations, creator_profiles, users, waitlist_entries CASCADE'
    );
  });

  it('is let in, along with their waitlist entry, and can finish signing up', async () => {
    const { userId, entryId } = await seedBuyer('waitlist_pending');

    await expect(
      admitPaidUser({ appUserId: userId, cacheKeys: ['ba-1', userId] })
    ).resolves.toEqual({ admitted: true });

    expect((await readUser(userId))?.userStatus).toBe('waitlist_approved');
    expect((await readEntry(entryId))?.status).toBe('approved');
    expect(await h.db.select().from(waitlistAuditLogs)).toEqual([
      expect.objectContaining({
        waitlistEntryId: entryId,
        // Never 'admin': payment is not proof of who the artist is.
        actorType: 'system',
        fromStatus: 'waitlisted',
        toStatus: 'approved',
        reason: 'paid_subscription',
      }),
    ]);
    expect(h.invalidate.mock.calls.map(call => call[0]).sort()).toEqual(
      ['ba-1', userId].sort()
    );

    // The mobile app completes a profile through this check.
    await expect(
      h.db.transaction(tx => markWaitlistSignedUpInTx(tx as never, userId))
    ).resolves.toEqual({ entryId });
    expect((await readUser(userId))?.userStatus).toBe('active');
  });

  it.each(['banned', 'suspended', 'active'] as const)(
    'changes nothing for a %s account',
    async userStatus => {
      const { userId, entryId } = await seedBuyer(userStatus);
      await expect(
        admitPaidUser({ appUserId: userId, cacheKeys: [] })
      ).resolves.toEqual({ admitted: false });
      expect((await readUser(userId))?.userStatus).toBe(userStatus);
      expect((await readEntry(entryId))?.status).toBe('waitlisted');
      expect(h.invalidate).not.toHaveBeenCalled();
    }
  );

  it('lets the buyer in without reopening a blocked entry', async () => {
    const { userId, entryId } = await seedBuyer('waitlist_pending', 'blocked');
    await expect(
      admitPaidUser({ appUserId: userId, cacheKeys: [] })
    ).resolves.toEqual({ admitted: true });
    expect((await readEntry(entryId))?.status).toBe('blocked');
  });

  it('still reports admission when a cache bust fails', async () => {
    h.invalidate.mockRejectedValue(new Error('redis down'));
    const { userId } = await seedBuyer('waitlist_pending');
    await expect(
      admitPaidUser({ appUserId: userId, cacheKeys: [] })
    ).resolves.toEqual({ admitted: true });
  });

  it('finds their finished interview until onboarding is complete', async () => {
    const { userId } = await seedBuyer('waitlist_approved');
    await expect(findUnfinishedOnboardingConversation(userId)).resolves.toBe(
      null
    );
    // An ordinary chat keeps no anonymous session and is never claimed.
    await h.db.insert(chatConversations).values({ userId, title: 'Chat' });
    await expect(findUnfinishedOnboardingConversation(userId)).resolves.toBe(
      null
    );
    const [interview] = await h.db
      .insert(chatConversations)
      .values({ userId, sessionId: 'session-1' })
      .returning({ id: chatConversations.id });
    await expect(findUnfinishedOnboardingConversation(userId)).resolves.toEqual(
      { id: interview?.id }
    );

    const [profile] = await h.db
      .insert(creatorProfiles)
      .values({
        userId,
        creatorType: 'artist',
        username: 'buyer',
        usernameNormalized: 'buyer',
        displayName: 'Buyer',
      })
      .returning({ id: creatorProfiles.id });
    // A handle held for the waitlist is not a finished onboarding.
    await expect(findUnfinishedOnboardingConversation(userId)).resolves.toEqual(
      { id: interview?.id }
    );
    await h.db
      .update(creatorProfiles)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(creatorProfiles.id, profile?.id ?? ''));
    await expect(findUnfinishedOnboardingConversation(userId)).resolves.toBe(
      null
    );
  });
});
