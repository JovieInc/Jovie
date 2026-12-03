import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import {
  discogReleases,
  providerLinks,
  providers,
} from '@/lib/db/schema/content';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import { userProfileClaims } from '@/lib/db/schema/profiles';
import {
  type TestAccountGrantKind,
  testAccountGrants,
} from '@/lib/db/schema/test-account-grants';
import {
  CRAWL_CONTENT_FIXTURE,
  CRAWL_FIXTURE_RELEASE_ARTWORK_PATH,
} from '@/lib/synthetic/crawl-content-fixture';
import {
  PRODCERT_ADMIN_READBACK_EMAIL,
  PRODCERT_CHAT_HEALTH_CANARY_EMAIL,
} from '@/lib/synthetic/prodcert-identities';
import { isInternalOrTestAccountEmail } from '@/lib/utils/email';
import { isValidLeaseOwner, isValidLeaseRunId } from './test-account-lease';

/**
 * Time-boxed grants on the fixed production test fixtures (Tim, 2026-11-28,
 * B13: "let agents seed these 3 test accounts on prod, time-boxed, no
 * lasting admin").
 *
 * The only writer for B13. It acts on exactly three existing fixture
 * accounts, by exact address, and only on what its spec names:
 *
 *   - `admin-readback`: the admin test account gets admin until the grant
 *     ends (`users.admin_expires_at`, read by `effectiveIsAdmin`).
 *   - `chat-health-merch`: the chat test account gets a trial plan that
 *     ends with the grant, and one seeded release.
 *   - `crawl-chat`: the crawl test account gets one seeded chat.
 *
 * Rights end on their own at read time. `revokeEndedTestAccountGrants`
 * (`./test-account-grant-revoke.ts`, run by the scheduled cleanup job) then clears the role, ends the plan
 * and removes the seeded rows, each by its fixed id and owner. It never
 * deletes an account, and it never touches a real admin (one with no
 * `admin_expires_at`) or a billed account.
 */

export const TEST_ACCOUNT_GRANT_DEFAULT_TTL_HOURS = 24;
export const TEST_ACCOUNT_GRANT_MAX_TTL_HOURS = 7 * 24;
const HOUR_MS = 60 * 60 * 1000;

export const CHAT_HEALTH_SEED_RELEASE = Object.freeze({
  id: 'd8eccee2-50de-460f-bd14-fcf9021847f6',
  slug: 'chat-health-single',
  title: 'Chat Health Single',
});

export const CRAWL_SEED_CHAT = Object.freeze({
  conversationId: '2922244e-489e-403c-b9c0-686c0958918f',
  title: 'Plan the next release',
  messages: [
    {
      id: '6f97b3ce-7698-42a3-a5cd-5ac331c22ce2',
      role: 'user' as const,
      content: 'What should I do before my next release comes out?',
    },
    {
      id: 'f2f06814-b898-454b-847f-1632fabcbffb',
      role: 'assistant' as const,
      content:
        'Set the release date, add a pre-save link to your profile, and plan one post for release week.',
    },
  ],
});

export const TEST_ACCOUNT_GRANT_FIXTURES = Object.freeze({
  'admin-readback': {
    email: PRODCERT_ADMIN_READBACK_EMAIL,
    kinds: ['admin'],
  },
  'chat-health-merch': {
    email: PRODCERT_CHAT_HEALTH_CANARY_EMAIL,
    kinds: ['merch_plan', 'seed_release'],
  },
  'crawl-chat': {
    email: CRAWL_CONTENT_FIXTURE.email,
    kinds: ['seed_chat'],
  },
} as const satisfies Record<
  string,
  { email: string; kinds: readonly TestAccountGrantKind[] }
>);

export type TestAccountGrantFixture = keyof typeof TEST_ACCOUNT_GRANT_FIXTURES;
export const TEST_ACCOUNT_GRANT_FIXTURE_NAMES = Object.keys(
  TEST_ACCOUNT_GRANT_FIXTURES
) as TestAccountGrantFixture[];

export function isTestAccountGrantFixture(
  value: unknown
): value is TestAccountGrantFixture {
  return (
    typeof value === 'string' &&
    Object.hasOwn(TEST_ACCOUNT_GRANT_FIXTURES, value)
  );
}

export interface GrantTestAccountFixtureInput {
  readonly fixture: string;
  readonly owner: string;
  readonly runId: string;
  readonly ttlHours?: number;
  readonly now?: Date;
}

export type GrantTestAccountFixtureResult =
  | {
      readonly ok: true;
      readonly fixture: TestAccountGrantFixture;
      readonly email: string;
      readonly kinds: readonly TestAccountGrantKind[];
      readonly expiresAt: string;
    }
  | {
      readonly ok: false;
      readonly reason:
        | 'invalid_input'
        | 'fixture_missing'
        | 'fixture_has_no_profile'
        | 'permanent_admin'
        | 'billed_account';
    };

export interface FixtureUser {
  readonly id: string;
  readonly isAdmin: boolean;
  readonly adminExpiresAt: Date | null;
  readonly plan: string | null;
  readonly stripeSubscriptionId: string | null;
  readonly activeProfileId: string | null;
}

export async function readFixtureUser(
  db: DbOrTransaction,
  email: string
): Promise<FixtureUser | null> {
  const [row] = await db
    .select({
      id: users.id,
      isAdmin: users.isAdmin,
      adminExpiresAt: users.adminExpiresAt,
      plan: users.plan,
      stripeSubscriptionId: users.stripeSubscriptionId,
      activeProfileId: users.activeProfileId,
    })
    .from(users)
    .where(
      and(
        drizzleSql`lower(trim(${users.email})) = ${email}`,
        isNull(users.deletedAt)
      )
    )
    .limit(1);
  return row ?? null;
}

/** The profile the fixture owns: its active profile, and only if it holds the owner claim. */
export async function readOwnedProfileId(
  db: DbOrTransaction,
  user: FixtureUser
): Promise<string | null> {
  if (!user.activeProfileId) return null;
  const [claim] = await db
    .select({ id: userProfileClaims.creatorProfileId })
    .from(userProfileClaims)
    .where(
      and(
        eq(userProfileClaims.userId, user.id),
        eq(userProfileClaims.creatorProfileId, user.activeProfileId),
        eq(userProfileClaims.role, 'owner')
      )
    )
    .limit(1);
  return claim?.id ?? null;
}

function resolveTtlHours(ttlHours: number | undefined): number | null {
  const ttl = ttlHours ?? TEST_ACCOUNT_GRANT_DEFAULT_TTL_HOURS;
  if (!Number.isFinite(ttl) || ttl <= 0) return null;
  if (ttl > TEST_ACCOUNT_GRANT_MAX_TTL_HOURS) return null;
  return ttl;
}

/**
 * Grants a fixture's rights and seeds its rows, tagged with owner, run and
 * end time. Asking again while a grant is open moves its end time and owner
 * to the new request (one open grant per kind and account). Every guard
 * runs before any write, so a refusal writes nothing.
 */
export async function grantTestAccountFixture(
  db: DbOrTransaction,
  input: GrantTestAccountFixtureInput
): Promise<GrantTestAccountFixtureResult> {
  const ttl = resolveTtlHours(input.ttlHours);
  if (
    !isTestAccountGrantFixture(input.fixture) ||
    !isValidLeaseOwner(input.owner) ||
    !isValidLeaseRunId(input.runId) ||
    ttl === null
  ) {
    return { ok: false, reason: 'invalid_input' };
  }
  const fixture = input.fixture;
  const spec = TEST_ACCOUNT_GRANT_FIXTURES[fixture];
  // Defense in depth: every fixture address must classify as a test account.
  if (!isInternalOrTestAccountEmail(spec.email)) {
    return { ok: false, reason: 'invalid_input' };
  }
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + ttl * HOUR_MS);
  const kinds: readonly TestAccountGrantKind[] = spec.kinds;

  const user = await readFixtureUser(db, spec.email);
  if (!user) return { ok: false, reason: 'fixture_missing' };

  if (kinds.includes('admin') && user.isAdmin && user.adminExpiresAt === null) {
    // Already a permanent admin: a time box must never shorten or end it.
    return { ok: false, reason: 'permanent_admin' };
  }
  if (
    kinds.includes('merch_plan') &&
    (user.stripeSubscriptionId !== null ||
      (user.plan !== null && user.plan !== 'free' && user.plan !== 'trial'))
  ) {
    return { ok: false, reason: 'billed_account' };
  }
  let profileId: string | null = null;
  if (kinds.includes('seed_release') || kinds.includes('seed_chat')) {
    profileId = await readOwnedProfileId(db, user);
    if (!profileId) return { ok: false, reason: 'fixture_has_no_profile' };
  }

  for (const kind of kinds) {
    await recordGrant(db, {
      kind,
      email: spec.email,
      owner: input.owner,
      runId: input.runId,
      now,
      expiresAt,
    });
    await applyGrant(db, kind, { user, profileId, now, expiresAt });
  }

  return {
    ok: true,
    fixture,
    email: spec.email,
    kinds,
    expiresAt: expiresAt.toISOString(),
  };
}

async function recordGrant(
  db: DbOrTransaction,
  grant: {
    kind: TestAccountGrantKind;
    email: string;
    owner: string;
    runId: string;
    now: Date;
    expiresAt: Date;
  }
): Promise<void> {
  const [open] = await db
    .select({ id: testAccountGrants.id })
    .from(testAccountGrants)
    .where(
      and(
        eq(testAccountGrants.kind, grant.kind),
        eq(testAccountGrants.email, grant.email),
        isNull(testAccountGrants.revokedAt)
      )
    )
    .limit(1);
  if (open) {
    await db
      .update(testAccountGrants)
      .set({
        owner: grant.owner,
        runId: grant.runId,
        expiresAt: drizzleSql`greatest(${testAccountGrants.createdAt}, ${grant.expiresAt})`,
      })
      .where(eq(testAccountGrants.id, open.id));
    return;
  }
  await db.insert(testAccountGrants).values({
    kind: grant.kind,
    email: grant.email,
    owner: grant.owner,
    runId: grant.runId,
    createdAt: grant.now,
    expiresAt: grant.expiresAt,
  });
}

async function applyGrant(
  db: DbOrTransaction,
  kind: TestAccountGrantKind,
  ctx: {
    user: FixtureUser;
    profileId: string | null;
    now: Date;
    expiresAt: Date;
  }
): Promise<void> {
  const { user, profileId, now, expiresAt } = ctx;
  switch (kind) {
    case 'admin':
      await db
        .update(users)
        .set({ isAdmin: true, adminExpiresAt: expiresAt, updatedAt: now })
        .where(eq(users.id, user.id));
      return;
    case 'merch_plan':
      await db
        .update(users)
        .set({ plan: 'trial', trialEndsAt: expiresAt, updatedAt: now })
        .where(eq(users.id, user.id));
      return;
    case 'seed_release':
      if (profileId) await seedRelease(db, profileId, now);
      return;
    case 'seed_chat':
      if (profileId) await seedChat(db, user.id, profileId, now);
      return;
  }
}

async function seedRelease(
  db: DbOrTransaction,
  profileId: string,
  now: Date
): Promise<void> {
  const release = CHAT_HEALTH_SEED_RELEASE;
  // The fixed id may only ever belong to this fixture's profile.
  const [existing] = await db
    .select({ creatorProfileId: discogReleases.creatorProfileId })
    .from(discogReleases)
    .where(eq(discogReleases.id, release.id))
    .limit(1);
  if (existing && existing.creatorProfileId !== profileId) {
    throw new Error('Refusing to seed: the seed release id belongs elsewhere');
  }
  const values = {
    creatorProfileId: profileId,
    title: release.title,
    slug: release.slug,
    releaseType: 'single' as const,
    releaseDate: new Date('2026-01-01T00:00:00.000Z'),
    status: 'released',
    deletedAt: null,
    artworkUrl: CRAWL_FIXTURE_RELEASE_ARTWORK_PATH,
    totalTracks: 1,
    sourceType: 'manual' as const,
    updatedAt: now,
  };
  await db
    .insert(discogReleases)
    .values({ id: release.id, ...values })
    .onConflictDoUpdate({ target: discogReleases.id, set: values });
  await db
    .insert(libraryAssetApprovalStatuses)
    .values({
      creatorProfileId: profileId,
      assetId: release.id,
      itemKind: 'release',
      approvalStatus: 'approved',
      profileVisibility: 'visible',
    })
    .onConflictDoUpdate({
      target: [
        libraryAssetApprovalStatuses.creatorProfileId,
        libraryAssetApprovalStatuses.assetId,
      ],
      set: {
        itemKind: 'release',
        approvalStatus: 'approved',
        profileVisibility: 'visible',
        updatedAt: now,
      },
    });
  // A Spotify search link, which the release-eligibility rule needs; a
  // search names no real artist's catalog.
  await db
    .insert(providers)
    .values({
      id: 'spotify',
      displayName: 'Spotify',
      kind: 'music_streaming',
      baseUrl: 'https://open.spotify.com',
    })
    .onConflictDoNothing();
  await db
    .insert(providerLinks)
    .values({
      providerId: 'spotify',
      ownerType: 'release',
      releaseId: release.id,
      url: `https://open.spotify.com/search/${encodeURIComponent(release.title)}`,
      isPrimary: true,
      sourceType: 'manual',
    })
    .onConflictDoNothing();
}

async function seedChat(
  db: DbOrTransaction,
  userId: string,
  profileId: string,
  now: Date
): Promise<void> {
  const chat = CRAWL_SEED_CHAT;
  const [existing] = await db
    .select({ userId: chatConversations.userId })
    .from(chatConversations)
    .where(eq(chatConversations.id, chat.conversationId))
    .limit(1);
  if (existing && existing.userId !== userId) {
    throw new Error('Refusing to seed: the seed chat id belongs elsewhere');
  }
  await db
    .insert(chatConversations)
    .values({
      id: chat.conversationId,
      userId,
      creatorProfileId: profileId,
      title: chat.title,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: chatConversations.id,
      set: { title: chat.title, updatedAt: now },
    });
  for (const [index, message] of chat.messages.entries()) {
    await db
      .insert(chatMessages)
      .values({
        id: message.id,
        conversationId: chat.conversationId,
        role: message.role,
        content: message.content,
        createdAt: new Date(now.getTime() + index),
      })
      .onConflictDoNothing();
  }
}
