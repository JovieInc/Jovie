import { and, sql as drizzleSql, eq, inArray, isNull, lte } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { chatConversations } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import {
  type TestAccountGrantKind,
  testAccountGrants,
} from '@/lib/db/schema/test-account-grants';
import {
  CHAT_HEALTH_SEED_RELEASE,
  CRAWL_SEED_CHAT,
  isTestAccountGrantFixture,
  readFixtureUser,
  readOwnedProfileId,
  TEST_ACCOUNT_GRANT_FIXTURES,
} from './test-account-grants';

/**
 * Ending B13 fixture grants (see `./test-account-grants.ts`). The scheduled
 * cleanup job calls `revokeEndedTestAccountGrants`; an agent ends its own
 * grant early with `releaseTestAccountFixture`. Neither deletes an account.
 */

export interface RevokeEndedTestAccountGrantsReport {
  readonly revoked: number;
  readonly byKind: Readonly<Partial<Record<TestAccountGrantKind, number>>>;
}

/**
 * Ends every open grant whose time is up: clears the role, ends the plan,
 * and removes the seeded rows, each by its fixed id and fixture owner.
 * Run by the scheduled cleanup job. Idempotent.
 */
export async function revokeEndedTestAccountGrants(
  db: DbOrTransaction,
  now: Date = new Date()
): Promise<RevokeEndedTestAccountGrantsReport> {
  const ended = await db
    .select({
      id: testAccountGrants.id,
      kind: testAccountGrants.kind,
      email: testAccountGrants.email,
    })
    .from(testAccountGrants)
    .where(
      and(
        isNull(testAccountGrants.revokedAt),
        lte(testAccountGrants.expiresAt, now)
      )
    );
  const byKind: Partial<Record<TestAccountGrantKind, number>> = {};
  for (const grant of ended) {
    await undoGrant(db, grant.kind, grant.email, now);
    byKind[grant.kind] = (byKind[grant.kind] ?? 0) + 1;
  }
  if (ended.length > 0) {
    await db
      .update(testAccountGrants)
      .set({ revokedAt: now })
      .where(
        inArray(
          testAccountGrants.id,
          ended.map(g => g.id)
        )
      );
  }
  return { revoked: ended.length, byKind };
}

async function undoGrant(
  db: DbOrTransaction,
  kind: TestAccountGrantKind,
  email: string,
  now: Date
): Promise<void> {
  const user = await readFixtureUser(db, email);
  if (!user) return;
  switch (kind) {
    case 'admin':
      // Only a time-boxed admin: a real admin has no admin_expires_at.
      await db
        .update(users)
        .set({ isAdmin: false, adminExpiresAt: null, updatedAt: now })
        .where(
          and(
            eq(users.id, user.id),
            drizzleSql`${users.adminExpiresAt} IS NOT NULL`
          )
        );
      return;
    case 'merch_plan':
      await db
        .update(users)
        .set({ plan: 'free', trialEndsAt: null, updatedAt: now })
        .where(
          and(
            eq(users.id, user.id),
            eq(users.plan, 'trial'),
            isNull(users.stripeSubscriptionId)
          )
        );
      return;
    case 'seed_release': {
      const profileId = await readOwnedProfileId(db, user);
      if (!profileId) return;
      await db
        .update(discogReleases)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(discogReleases.id, CHAT_HEALTH_SEED_RELEASE.id),
            eq(discogReleases.creatorProfileId, profileId)
          )
        );
      return;
    }
    case 'seed_chat':
      await db
        .delete(chatConversations)
        .where(
          and(
            eq(chatConversations.id, CRAWL_SEED_CHAT.conversationId),
            eq(chatConversations.userId, user.id)
          )
        );
      return;
  }
}

/** Ends a fixture's open grants now; the cleanup job removes the rows on its next pass. */
export async function releaseTestAccountFixture(
  db: DbOrTransaction,
  input: { readonly fixture: string; readonly now?: Date }
): Promise<
  | { readonly ok: true; readonly released: number }
  | { readonly ok: false; readonly reason: 'invalid_input' }
> {
  if (!isTestAccountGrantFixture(input.fixture)) {
    return { ok: false, reason: 'invalid_input' };
  }
  const now = input.now ?? new Date();
  const spec = TEST_ACCOUNT_GRANT_FIXTURES[input.fixture];
  const released = await db
    .update(testAccountGrants)
    .set({
      expiresAt: drizzleSql`least(${testAccountGrants.expiresAt}, greatest(${testAccountGrants.createdAt}, ${now}))`,
    })
    .where(
      and(
        eq(testAccountGrants.email, spec.email),
        isNull(testAccountGrants.revokedAt)
      )
    )
    .returning({ id: testAccountGrants.id });
  return { ok: true, released: released.length };
}
