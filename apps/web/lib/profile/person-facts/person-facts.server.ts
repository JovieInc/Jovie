import 'server-only';

import { and, asc, sql as drizzleSql, eq } from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { requireAuth } from '@/lib/auth/session';
import { type DbOrTransaction, db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { creatorPersonFacts } from '@/lib/db/schema/creator-person-facts';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { primaryAboutRole } from './about';
import {
  CREATOR_ROLES,
  type CreatorRole,
  PERSON_FACT_VISIBILITIES,
  type PersonFactVisibility,
} from './registry';
import { validatePersonFact } from './units';

async function assertOwner(
  tx: DbOrTransaction,
  profileId: string,
  actorId: string
) {
  const access = await getExactProfileAccess(tx, actorId, profileId);
  if (!access.ok || access.ownerUserId !== actorId) {
    throw new Error('Person facts are available to the profile owner');
  }
}

export async function getPersonFacts(profileId: string) {
  const actorId = await requireAuth();
  return runAtomicDbOperation(
    async tx => {
      await assertOwner(tx, profileId, actorId);
      return tx
        .select()
        .from(creatorPersonFacts)
        .where(eq(creatorPersonFacts.creatorProfileId, profileId))
        .orderBy(asc(creatorPersonFacts.fieldKey));
    },
    { actorId, retry: 'never' }
  );
}

export async function getPublicPersonFacts(profileId: string) {
  const facts = await db
    .select({
      fieldKey: creatorPersonFacts.fieldKey,
      value: creatorPersonFacts.value,
      visibility: creatorPersonFacts.visibility,
    })
    .from(creatorPersonFacts)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, creatorPersonFacts.creatorProfileId)
    )
    .where(
      and(
        eq(creatorPersonFacts.creatorProfileId, profileId),
        eq(creatorPersonFacts.visibility, 'public'),
        eq(creatorProfiles.isPublic, true)
      )
    )
    .orderBy(asc(creatorPersonFacts.fieldKey));

  return facts
    .filter(fact => fact.visibility === 'public')
    .map(({ fieldKey, value }) => ({
      fieldKey,
      value:
        'date' in value && value.monthDayOnly
          ? { ...value, date: `--${value.date.slice(-5)}` }
          : value,
    }));
}

export async function getPublicAboutFacts(profileId: string) {
  const [profile] = await db
    .select({ roles: creatorProfiles.roles })
    .from(creatorProfiles)
    .where(
      and(eq(creatorProfiles.id, profileId), eq(creatorProfiles.isPublic, true))
    )
    .limit(1);
  const roles = profile?.roles ?? [];
  if (!primaryAboutRole(roles)) return null;
  return { roles, facts: await getPublicPersonFacts(profileId) };
}

export class PersonFactsVersionConflict extends Error {
  constructor(public readonly expectedVersion: number | undefined) {
    super('Profile has been modified by another request');
  }
}

async function updateProfileVersion(
  tx: DbOrTransaction,
  profileId: string,
  expectedVersion: number | undefined,
  roles?: CreatorRole[]
) {
  const [profile] = await tx
    .select({ version: creatorProfiles.profileEditVersion })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId));
  const version = expectedVersion ?? profile?.version;
  if (version === undefined) throw new PersonFactsVersionConflict(version);

  const [updated] = await tx
    .update(creatorProfiles)
    .set({
      roles,
      profileEditVersion: drizzleSql`${creatorProfiles.profileEditVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        eq(creatorProfiles.profileEditVersion, version)
      )
    )
    .returning({ profileEditVersion: creatorProfiles.profileEditVersion });
  if (!updated) throw new PersonFactsVersionConflict(version);
  return updated;
}

export async function setPersonFact(
  profileId: string,
  key: string,
  value: unknown,
  visibility: PersonFactVisibility,
  expectedVersion?: number
) {
  const canonical = validatePersonFact(key, value);
  if (!PERSON_FACT_VISIBILITIES.includes(visibility))
    throw new TypeError('Invalid person fact visibility');

  const actorId = await requireAuth();
  return runAtomicDbOperation(
    async tx => {
      await assertOwner(tx, profileId, actorId);
      const revision = await updateProfileVersion(
        tx,
        profileId,
        expectedVersion
      );
      await tx
        .insert(creatorPersonFacts)
        .values({
          creatorProfileId: profileId,
          fieldKey: key,
          value: canonical,
          visibility,
        })
        .onConflictDoUpdate({
          target: [
            creatorPersonFacts.creatorProfileId,
            creatorPersonFacts.fieldKey,
          ],
          set: { value: canonical, visibility, updatedAt: new Date() },
        });
      return revision;
    },
    { actorId, retry: 'never' }
  );
}

export async function setProfileRoles(
  profileId: string,
  roles: readonly CreatorRole[],
  expectedVersion?: number
) {
  if (
    !Array.isArray(roles) ||
    Array.from(roles).some(role => !CREATOR_ROLES.includes(role))
  ) {
    throw new TypeError('Invalid creator role');
  }
  const orderedRoles = [...new Set(roles)];
  const actorId = await requireAuth();
  return runAtomicDbOperation(
    async tx => {
      await assertOwner(tx, profileId, actorId);
      return updateProfileVersion(tx, profileId, expectedVersion, orderedRoles);
    },
    { actorId, retry: 'never' }
  );
}
