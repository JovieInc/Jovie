import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/notifications/preferences/route';
import { createProfileForExistingUser } from '@/app/onboarding/actions/profile-setup';
import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { updateContentPreferencesDomain } from '@/lib/notifications/domain';
import { generateSubscriptionManagementToken } from '@/lib/notifications/management-token';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for notification preference updates (JOV-14474).
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/env-server')>();
  return {
    ...actual,
    // env is a Proxy over process.env with an empty target, so spreading it
    // copies nothing; delegate reads instead.
    env: new Proxy(actual.env, {
      get: (target, prop, receiver) =>
        prop === 'RESEND_API_KEY'
          ? 'test-resend-key-for-outcome'
          : Reflect.get(target, prop, receiver),
    }),
  };
});
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/rate-limit', () => ({
  generalLimiter: {
    limit: vi.fn(async () => ({ success: true, limit: 100, remaining: 99 })),
  },
  getClientIP: vi.fn().mockReturnValue('127.0.0.1'),
  createRateLimitHeaders: vi.fn().mockReturnValue({}),
}));

setupDatabaseBeforeAll();

const createdUserIds: string[] = [];
const createdProfileIds: string[] = [];
const createdSubscriptionIds: string[] = [];

afterEach(async () => {
  if (createdSubscriptionIds.length > 0) {
    await db
      .delete(notificationSubscriptions)
      .where(inArray(notificationSubscriptions.id, createdSubscriptionIds));
  }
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
  createdSubscriptionIds.length = 0;
  createdProfileIds.length = 0;
  createdUserIds.length = 0;
});

async function createArtistWithSubscriber(): Promise<{
  profileId: string;
  email: string;
  subscriptionId: string;
}> {
  const suffix = randomUUID().slice(0, 12);
  const fanEmail = `fan-${suffix}@example.com`;
  const [user] = await db
    .insert(users)
    .values({
      clerkId: `integration_notif_${suffix}`,
      email: `artist-${suffix}@example.com`,
      userStatus: 'active',
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  const result = await db.transaction(tx =>
    createProfileForExistingUser(tx, user.id, `notif-${suffix}`, 'Notif Artist')
  );
  expect(result.status).toBe('created');
  const profileId = result.profileId as string;
  createdProfileIds.push(profileId);

  const [subscription] = await db
    .insert(notificationSubscriptions)
    .values({
      creatorProfileId: profileId,
      channel: 'email',
      email: fanEmail,
      confirmedAt: new Date(),
      preferences: {
        releasePreview: true,
        releaseDay: true,
        newMusic: true,
        tourDates: true,
        merch: true,
        general: true,
      },
    })
    .returning({ id: notificationSubscriptions.id });
  createdSubscriptionIds.push(subscription.id);
  return { profileId, email: fanEmail, subscriptionId: subscription.id };
}

async function readMerchPref(subscriptionId: string): Promise<boolean | null> {
  const [row] = await db
    .select({ preferences: notificationSubscriptions.preferences })
    .from(notificationSubscriptions)
    .where(eq(notificationSubscriptions.id, subscriptionId));
  return row?.preferences?.merch ?? null;
}

describe('change notification preferences (outcome)', () => {
  it('opts out through PATCH and reads merch=false from the database', async () => {
    const { profileId, email, subscriptionId } =
      await createArtistWithSubscriber();

    const request = new Request(
      'http://localhost/api/notifications/preferences',
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          artist_id: profileId,
          email,
          preferences: { merch: false },
        }),
      }
    );
    const response = await PATCH(new NextRequest(request));
    expect(response.status).toBe(200);
    expect(await readMerchPref(subscriptionId)).toBe(false);
  });

  it('blocks scope escalation without a management token and allows it with one', async () => {
    const { profileId, email, subscriptionId } =
      await createArtistWithSubscriber();
    await db
      .update(notificationSubscriptions)
      .set({
        preferences: {
          releasePreview: true,
          releaseDay: true,
          newMusic: true,
          tourDates: true,
          merch: false,
          general: true,
        },
      })
      .where(eq(notificationSubscriptions.id, subscriptionId));

    const blocked = await updateContentPreferencesDomain({
      artist_id: profileId,
      email,
      preferences: { merch: true },
    });
    expect(blocked.status).toBe(403);
    expect(await readMerchPref(subscriptionId)).toBe(false);

    const token = generateSubscriptionManagementToken(profileId, email);
    expect(token).toBeTruthy();
    const allowed = await updateContentPreferencesDomain(
      {
        artist_id: profileId,
        email,
        preferences: { merch: true },
      },
      { managementToken: token }
    );
    expect(allowed.status).toBe(200);
    expect(await readMerchPref(subscriptionId)).toBe(true);
  });
});
