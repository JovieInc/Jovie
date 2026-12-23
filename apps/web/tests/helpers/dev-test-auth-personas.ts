import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { DEV_TEST_AUTH_PERSONA_PROFILES } from '@/lib/auth/dev-test-auth-persona-profiles';
import type { DevTestAuthPersona } from '@/lib/auth/dev-test-auth-types';
import {
  DEFAULT_TEST_AVATAR_URL,
  ensureCreatorProfileRecord,
  ensureSocialLinkRecord,
  ensureUserProfileClaim,
  ensureUserRecord,
  getDeterministicTestClerkId,
  setActiveProfileForUser,
} from '@/lib/testing/test-user-provision.server';

interface PersonaSeedConfig {
  readonly persona: DevTestAuthPersona;
  readonly email: string;
  readonly username: string;
  readonly fullName: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly isAdmin: boolean;
  readonly bio: string;
  readonly venmoHandle: string;
  readonly spotifyUrl: string | null;
}

export interface DevTestAuthPersonaActor {
  readonly persona: DevTestAuthPersona;
  readonly clerkUserId: string;
  readonly email: string;
  readonly username: string;
  readonly profilePath: string;
}

function createBypassProvisioningDb() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required to provision a dev test auth persona.'
    );
  }

  return drizzle(neon(databaseUrl));
}

let bypassProvisioningDb: ReturnType<typeof createBypassProvisioningDb> | null =
  null;

function getBypassProvisioningDb() {
  bypassProvisioningDb ??= createBypassProvisioningDb();
  return bypassProvisioningDb;
}

function splitFullName(fullName: string) {
  const [firstName = fullName, ...rest] = fullName.trim().split(/\s+/);
  return {
    firstName,
    lastName: rest.join(' ').trim() || '',
  };
}

function resolvePersonaSeedConfig(
  persona: DevTestAuthPersona
): PersonaSeedConfig {
  const profile = DEV_TEST_AUTH_PERSONA_PROFILES[persona];
  const { firstName, lastName } = splitFullName(profile.fullName);

  return {
    persona,
    email: DEFAULT_DEV_TEST_AUTH_EMAILS[persona],
    username: profile.username,
    fullName: profile.fullName,
    firstName,
    lastName,
    isAdmin: persona === 'admin',
    bio: profile.bio,
    venmoHandle: profile.venmoHandle,
    spotifyUrl: profile.spotifyUrl,
  };
}

export function resolveDevTestAuthPersona(
  value: string | null | undefined
): DevTestAuthPersona | null {
  if (
    value === 'creator' ||
    value === 'creator-ready' ||
    value === 'creator-heavy' ||
    value === 'admin'
  ) {
    return value;
  }

  return null;
}

export async function ensureDevTestAuthPersona(
  persona: DevTestAuthPersona
): Promise<DevTestAuthPersonaActor> {
  const database = getBypassProvisioningDb();
  const config = resolvePersonaSeedConfig(persona);
  const clerkUserId = getDeterministicTestClerkId(config.email);
  const { id: dbUserId } = await ensureUserRecord(database, {
    clerkId: clerkUserId,
    email: config.email,
    name: config.fullName,
    userStatus: 'active',
    isAdmin: config.isAdmin,
    ...(persona === 'creator-ready' || persona === 'creator-heavy'
      ? { plan: 'pro' as const, isPro: true, billingUpdatedAt: new Date() }
      : {}),
  });
  const isIncompleteCreatorPersona = persona === 'creator';
  const profileId = await ensureCreatorProfileRecord(database, {
    userId: dbUserId,
    creatorType: 'artist',
    username: config.username,
    usernameNormalized: config.username.toLowerCase(),
    displayName: config.fullName,
    bio: config.bio,
    venmoHandle: config.venmoHandle,
    avatarUrl: DEFAULT_TEST_AVATAR_URL,
    spotifyUrl: config.spotifyUrl,
    appleMusicUrl: null,
    appleMusicId: null,
    youtubeMusicId: null,
    deezerId: null,
    tidalId: null,
    soundcloudId: null,
    isPublic: !config.isAdmin && !isIncompleteCreatorPersona,
    isVerified: false,
    isClaimed: true,
    ingestionStatus: 'idle',
    onboardingCompletedAt: isIncompleteCreatorPersona ? null : new Date(),
  });

  await ensureUserProfileClaim(database, dbUserId, profileId);
  await setActiveProfileForUser(database, dbUserId, profileId);

  if (!config.isAdmin) {
    await ensureSocialLinkRecord(database, {
      creatorProfileId: profileId,
      platform: 'venmo',
      platformType: 'payment',
      url: `https://venmo.com/${config.venmoHandle}`,
      displayText: 'Tip on Venmo',
      isActive: true,
      sortOrder: 1,
      state: 'active',
    });
  }

  return {
    persona,
    clerkUserId,
    email: config.email,
    username: config.username,
    profilePath: `/${config.username}`,
  };
}
