import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as switchRoute } from '@/app/api/dashboard/profile/switch/route';
import { switchActiveProfile } from '@/app/app/(shell)/dashboard/actions/switch-profile';
import { createProfileForExistingUser } from '@/app/onboarding/actions/profile-setup';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for switching the active profile (JOV-14474).
 */

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: session.userId }),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));

setupDatabaseBeforeAll();

const createdUserIds: string[] = [];
const createdProfileIds: string[] = [];

afterEach(async () => {
  session.userId = null;
  if (createdUserIds.length > 0) {
    await db
      .update(users)
      .set({ activeProfileId: null })
      .where(inArray(users.id, createdUserIds));
  }
  if (createdProfileIds.length > 0) {
    await db
      .delete(userProfileClaims)
      .where(inArray(userProfileClaims.creatorProfileId, createdProfileIds));
    await db
      .delete(creatorProfiles)
      .where(inArray(creatorProfiles.id, createdProfileIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  createdProfileIds.length = 0;
  createdUserIds.length = 0;
});

async function createOwnedProfile(
  label: string
): Promise<{ userId: string; profileId: string }> {
  const suffix = randomUUID().slice(0, 12);
  const [user] = await db
    .insert(users)
    .values({
      clerkId: `integration_switch_${suffix}`,
      email: `integration-switch-${suffix}@example.com`,
      userStatus: 'active',
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  const result = await db.transaction(tx =>
    createProfileForExistingUser(tx, user.id, `${label}-${suffix}`, label)
  );
  expect(result.status).toBe('created');
  const profileId = result.profileId as string;
  createdProfileIds.push(profileId);
  return { userId: user.id, profileId };
}

async function createSecondProfile(
  userId: string,
  label: string
): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  const username = `sw2-${suffix}`;
  const [profile] = await db
    .insert(creatorProfiles)
    .values({
      userId,
      creatorType: 'artist',
      username,
      usernameNormalized: username,
      displayName: label,
      isPublic: true,
      isClaimed: true,
      claimedAt: new Date(),
      onboardingCompletedAt: new Date(),
      settings: {},
      theme: {},
      ingestionStatus: 'idle',
    })
    .returning({ id: creatorProfiles.id });
  await db.insert(userProfileClaims).values({
    userId,
    creatorProfileId: profile.id,
    role: 'owner',
  });
  createdProfileIds.push(profile.id);
  return profile.id;
}

describe('switch the active profile (outcome)', () => {
  it('updates activeProfileId through the API route and server action', async () => {
    const owner = await createOwnedProfile('Switch Alpha');
    const secondId = await createSecondProfile(owner.userId, 'Switch Beta');
    session.userId = owner.userId;

    const routeRes = await switchRoute(
      new Request('http://localhost/api/dashboard/profile/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profileId: secondId }),
      })
    );
    expect(routeRes.status).toBe(200);

    const [afterRoute] = await db
      .select({ activeProfileId: users.activeProfileId })
      .from(users)
      .where(eq(users.id, owner.userId));
    expect(afterRoute?.activeProfileId).toBe(secondId);

    const actionResult = await switchActiveProfile(owner.profileId);
    expect(actionResult.success).toBe(true);

    const [afterAction] = await db
      .select({ activeProfileId: users.activeProfileId })
      .from(users)
      .where(eq(users.id, owner.userId));
    expect(afterAction?.activeProfileId).toBe(owner.profileId);
  });

  it('refuses another user profile and signed-out callers', async () => {
    const owner = await createOwnedProfile('Switch Guard');
    const stranger = await createOwnedProfile('Switch Stranger');
    session.userId = owner.userId;

    const hijack = await switchActiveProfile(stranger.profileId);
    expect(hijack.success).toBe(false);

    const [unchanged] = await db
      .select({ activeProfileId: users.activeProfileId })
      .from(users)
      .where(eq(users.id, owner.userId));
    expect(unchanged?.activeProfileId).toBe(owner.profileId);

    session.userId = null;
    const signedOut = await switchRoute(
      new Request('http://localhost/api/dashboard/profile/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profileId: owner.profileId }),
      })
    );
    expect(signedOut.status).toBe(401);
  });
});
