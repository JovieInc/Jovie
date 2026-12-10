import 'server-only';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { isOpaqueInternalProfileHandle } from '@/lib/profile/opaque-internal-profile-handle';
import {
  ORDINARY_RUN_PUBLICATION_KEY,
  ORDINARY_RUN_PUBLICATION_SCOPE_SQL,
} from '@/lib/profile/ordinary-run-publication';
import { isPublicProfilePublished } from '@/lib/profile/public-profile-access';
import {
  isTestProfileDirectUrlExempt,
  shouldHideTestProfileFromDirectUrl,
} from '@/lib/profile/test-profile-policy';
import {
  isPrivateLaunchFixtureHandle,
  PRIVATE_LAUNCH_FIXTURE,
} from '@/lib/synthetic/private-launch-fixture.mts';

function hasSyntheticTestFlag(settings: unknown): boolean {
  return (
    Boolean(settings) &&
    typeof settings === 'object' &&
    (settings as Record<string, unknown>).isSyntheticTestProfile === true
  );
}

export function isCreatorRowPubliclyVisible(row: {
  readonly handle: string;
  readonly isPublic: unknown;
  readonly settings?: unknown;
  readonly ownerEmail?: string | null;
}): boolean {
  if (isPrivateLaunchFixtureHandle(row.handle)) return false;
  if (!isPublicProfilePublished(row.isPublic)) return false;
  if (isOpaqueInternalProfileHandle(row.handle)) return false;
  if (
    row.settings &&
    typeof row.settings === 'object' &&
    Object.hasOwn(row.settings, ORDINARY_RUN_PUBLICATION_KEY)
  ) {
    return false;
  }
  if (
    hasSyntheticTestFlag(row.settings) &&
    !isTestProfileDirectUrlExempt({
      handle: row.handle,
      ownerEmail: row.ownerEmail,
      settings: row.settings,
    })
  ) {
    return false;
  }
  return !shouldHideTestProfileFromDirectUrl({
    handle: row.handle,
    ownerEmail: row.ownerEmail,
    settings: row.settings,
  });
}

export async function readPublicCreatorVisibilityByUsername(
  usernameNormalized: string
): Promise<{
  readonly id: string;
  readonly isClaimed: boolean | null;
} | null> {
  if (isPrivateLaunchFixtureHandle(usernameNormalized)) return null;
  const [row] = await db
    .select({
      id: creatorProfiles.id,
      usernameNormalized: creatorProfiles.usernameNormalized,
      isPublic: creatorProfiles.isPublic,
      isClaimed: creatorProfiles.isClaimed,
      settings: creatorProfiles.settings,
      ownerEmail: users.email,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(
      and(
        eq(creatorProfiles.usernameNormalized, usernameNormalized),
        drizzleSql.raw(`not ${ORDINARY_RUN_PUBLICATION_SCOPE_SQL}`)
      )
    )
    .limit(1);

  if (
    !row ||
    row.id === PRIVATE_LAUNCH_FIXTURE.profileId ||
    !isCreatorRowPubliclyVisible({
      handle: row.usernameNormalized,
      isPublic: row.isPublic,
      settings: row.settings,
      ownerEmail: row.ownerEmail,
    })
  ) {
    return null;
  }

  return { id: row.id, isClaimed: row.isClaimed };
}

export async function readPublicCreatorVisibilityById(
  profileId: string
): Promise<{
  readonly id: string;
  readonly username: string;
  readonly usernameNormalized: string;
  readonly isClaimed: boolean;
} | null> {
  if (profileId === PRIVATE_LAUNCH_FIXTURE.profileId) return null;
  const [row] = await db
    .select({
      id: creatorProfiles.id,
      username: creatorProfiles.username,
      usernameNormalized: creatorProfiles.usernameNormalized,
      isPublic: creatorProfiles.isPublic,
      isClaimed: creatorProfiles.isClaimed,
      settings: creatorProfiles.settings,
      ownerEmail: users.email,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        drizzleSql.raw(`not ${ORDINARY_RUN_PUBLICATION_SCOPE_SQL}`)
      )
    )
    .limit(1);

  if (
    !row ||
    !isCreatorRowPubliclyVisible({
      handle: row.usernameNormalized,
      isPublic: row.isPublic,
      settings: row.settings,
      ownerEmail: row.ownerEmail,
    })
  ) {
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    usernameNormalized: row.usernameNormalized,
    isClaimed: Boolean(row.isClaimed),
  };
}
