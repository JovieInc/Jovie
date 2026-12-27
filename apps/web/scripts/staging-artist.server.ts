import 'server-only';
import { and, sql as drizzleSql, eq, or } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import {
  userProfileClaims as claims,
  creatorProfiles as profiles,
} from '@/lib/db/schema/profiles';
import { waitlistEntries as entries } from '@/lib/db/schema/waitlist';
import { assertStagingReleaseFixtureDatabase } from '@/lib/synthetic/staging-release-fixture';
import { approveWaitlistEntryInTx } from '@/lib/waitlist/approval';
import {
  isWaitlistApprovedStatus,
  isWaitlistPendingStatus,
} from '@/lib/waitlist/state-machine';
import { seedArtistContent } from './staging-artist-content';

const handle = 'dogfoodstagingtest';

async function loadDraft(tx: DbOrTransaction, email: string) {
  const matches = await tx
    .select({
      id: users.id,
      entryId: users.waitlistEntryId,
      status: users.userStatus,
      active: users.activeProfileId,
      plan: users.plan,
      pro: users.isPro,
      deleted: users.deletedAt,
      price: users.stripePriceId,
      subscription: users.stripeSubscriptionId,
    })
    .from(users)
    .where(drizzleSql`lower(trim(${users.email})) = ${email}`)
    .limit(2)
    .for('update');
  const user = matches[0];
  if (
    matches.length !== 1 ||
    !user?.entryId ||
    user.deleted ||
    user.price ||
    user.subscription ||
    user.status === 'banned' ||
    user.status === 'suspended' ||
    !['free', 'pro'].includes(user.plan ?? 'free')
  )
    throw new Error('Invalid test user');
  const [entry] = await tx
    .select({ id: entries.id, status: entries.status })
    .from(entries)
    .where(
      and(
        eq(entries.id, user.entryId),
        drizzleSql`lower(trim(${entries.email})) = ${email}`
      )
    )
    .for('update');
  if (!entry) throw new Error('Missing waitlist receipt');
  // Approval can release a previous claim. Refuse ambiguous ownership first.
  const candidates = await tx
    .select({
      id: profiles.id,
      userId: profiles.userId,
      handle: profiles.usernameNormalized,
      entryId: profiles.waitlistEntryId,
      claimed: profiles.isClaimed,
      completed: profiles.onboardingCompletedAt,
      choice: profiles.ownerPublicationChoice,
      public: profiles.isPublic,
      name: profiles.displayName,
    })
    .from(profiles)
    .where(
      or(
        eq(profiles.waitlistEntryId, entry.id),
        and(eq(profiles.userId, user.id), eq(profiles.isClaimed, true))
      )
    )
    .limit(2)
    .for('update');
  const profile = candidates[0];
  if (
    candidates.length !== 1 ||
    profile?.handle !== handle ||
    profile.entryId !== entry.id ||
    (profile.userId && profile.userId !== user.id) ||
    (user.active && user.active !== profile.id) ||
    profile.public
  )
    throw new Error('Unexpected profile');
  const [owner] = await tx
    .select({ userId: claims.userId })
    .from(claims)
    .where(
      and(eq(claims.creatorProfileId, profile.id), eq(claims.role, 'owner'))
    )
    .for('update');
  if (owner && owner.userId !== user.id) throw new Error('Unexpected owner');
  return { user, entry, profile, owner };
}

export async function reconcileStagingArtist(apply: boolean) {
  assertStagingReleaseFixtureDatabase(process.env);
  const email = process.env.STAGING_TEST_ARTIST_EMAIL?.trim().toLowerCase();
  if (!email) return 'skipped: STAGING_TEST_ARTIST_EMAIL is unset';
  return runAtomicDbOperation(
    async tx => {
      const { user, entry, profile, owner } = await loadDraft(tx, email);
      const pending = isWaitlistPendingStatus(entry.status);
      if (
        !pending &&
        !(
          isWaitlistApprovedStatus(entry.status) &&
          profile.claimed &&
          profile.userId === user.id &&
          user.active === profile.id &&
          user.status !== 'waitlist_pending'
        )
      )
        throw new Error('Inconsistent admission');
      if (!apply) return 'dry-run';
      if (pending) {
        const result = await approveWaitlistEntryInTx(tx, entry.id, {
          actorType: 'system',
          reason: 'staging_test_artist',
          targetStatus: 'approved',
        });
        if (
          result.outcome !== 'approved' ||
          result.userId !== user.id ||
          result.profileId !== profile.id
        )
          throw new Error('Admission failed');
      }
      if (!owner)
        await tx.insert(claims).values({
          userId: user.id,
          creatorProfileId: profile.id,
          role: 'owner',
        });
      if (
        !profile.completed ||
        profile.choice !== false ||
        !profile.name?.trim()
      )
        await tx
          .update(profiles)
          .set({
            ownerPublicationChoice: false,
            onboardingCompletedAt: profile.completed ?? new Date(),
            displayName: profile.name?.trim() || 'Night Ferry',
          })
          .where(eq(profiles.id, profile.id));
      if (user.plan !== 'pro' || !user.pro)
        await tx
          .update(users)
          .set({ plan: 'pro', isPro: true })
          .where(eq(users.id, user.id));
      await seedArtistContent(tx, profile.id, user.id);
      return 'reconciled';
    },
    {
      actorId: 'staging-test-artist',
      system: true,
      retry: 'serialization',
      isolationLevel: 'serializable',
    }
  );
}
