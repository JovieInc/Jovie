import 'server-only';

import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  inArray,
  max,
} from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { UnauthorizedSessionError } from '@/lib/auth/session';
import { type DbOrTransaction, db } from '@/lib/db';
import {
  keptShots,
  kitElements,
  kitElementVersions,
  kitPins,
  kits,
} from '@/lib/db/schema/kit-library';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import { kitElementManifestSchema } from './element-manifest';
import type { KitCollection } from './kit-artboard-types';

/**
 * Kit library write/read layer (JOV-17677).
 *
 * Kit elements and shots are Work entities stored in version stacks: an
 * element stack (`work_type = 'kit_element'`) holds one manifest file per
 * locked version; a shot stack (`work_type = 'kept_shot'`) holds the image
 * and its region regenerations. Keeping a shot binds one exact image version
 * to its provenance and the element versions it used. Every write runs in
 * `runAtomicDbOperation` as the signed-in user, so RLS, the append-only
 * triggers and the version sequence guard all apply in one transaction.
 */

export class KitLibraryError extends Error {
  constructor(
    readonly code:
      | 'kit_not_found'
      | 'element_not_found'
      | 'shot_not_found'
      | 'kept_shot_not_found'
      | 'element_version_invalid'
      | 'element_unlocked',
    message: string
  ) {
    super(message);
    this.name = 'KitLibraryError';
  }
}

/** A file the caller already stored (Blob), bound to exactly one version. */
export type StoredFile = Readonly<{
  storageKey: string;
  storageUrl: string;
  checksumSha256: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}>;

/** Writes manifest bytes and returns where they live. Injected for tests. */
export type ManifestWriter = (input: {
  profileId: string;
  elementId: string;
  version: number;
  sha256: string;
  body: string;
}) => Promise<{ storageKey: string; storageUrl: string }>;

export async function requireKitAccess(input: {
  readonly userId: string;
  readonly profileId: string;
}): Promise<void> {
  const access = await getExactProfileAccess(db, input.userId, input.profileId);
  if (!access.ok) throw new UnauthorizedSessionError();
  const { isKitLibraryEnabled } = await import('./kit-flag');
  if (!(await isKitLibraryEnabled(input.userId))) {
    throw new KitLibraryError('kit_not_found', 'Kit not found');
  }
}

export async function ensureStack(
  tx: DbOrTransaction,
  profileId: string,
  workType: 'kit_element' | 'kept_shot',
  workId: string
) {
  await tx
    .insert(versionStacks)
    .values({ creatorProfileId: profileId, workType, workId })
    .onConflictDoNothing({
      target: [
        versionStacks.creatorProfileId,
        versionStacks.workType,
        versionStacks.workId,
      ],
    });
  const [stack] = await tx
    .update(versionStacks)
    .set({ updatedAt: drizzleSql`now()` })
    .where(
      and(
        eq(versionStacks.creatorProfileId, profileId),
        eq(versionStacks.workType, workType),
        eq(versionStacks.workId, workId)
      )
    )
    .returning({ id: versionStacks.id });
  if (!stack) throw new Error('Version stack was not created');
  return stack.id;
}

export async function nextStackVersion(tx: DbOrTransaction, stackId: string) {
  const [row] = await tx
    .select({ latest: max(assetVersions.versionNumber) })
    .from(assetVersions)
    .where(eq(assetVersions.stackId, stackId));
  return (row?.latest ?? 0) + 1;
}

export async function createKit(input: {
  profileId: string;
  actorUserId: string;
  name: string;
}) {
  const name = input.name.trim().slice(0, 120);
  const [row] = await db
    .insert(kits)
    .values({
      creatorProfileId: input.profileId,
      name,
      createdBy: input.actorUserId,
    })
    .returning({ id: kits.id, name: kits.name });
  if (!row) throw new Error('Kit insert returned no row');
  return row;
}

export async function requireOwnedKit(
  tx: DbOrTransaction,
  profileId: string,
  kitId: string
) {
  const [kit] = await tx
    .select({ id: kits.id, name: kits.name })
    .from(kits)
    .where(and(eq(kits.id, kitId), eq(kits.creatorProfileId, profileId)))
    .limit(1);
  if (!kit) throw new KitLibraryError('kit_not_found', 'Kit not found');
  return kit;
}

export async function requireOwnedElementVersions(
  tx: DbOrTransaction,
  profileId: string,
  versionIds: readonly string[]
) {
  const unique = [...new Set(versionIds)];
  if (unique.length === 0) return unique;
  const rows = await tx
    .select({ id: kitElementVersions.assetVersionId })
    .from(kitElementVersions)
    .where(
      and(
        eq(kitElementVersions.creatorProfileId, profileId),
        inArray(kitElementVersions.assetVersionId, unique)
      )
    );
  if (rows.length !== unique.length) {
    throw new KitLibraryError(
      'element_version_invalid',
      'A kit version in this shot is not yours'
    );
  }
  return unique;
}

/** The kit as a Work collection: elements with their pinned version, and kept shots. */
export async function readKitCollection(
  profileId: string,
  kitId: string
): Promise<KitCollection> {
  const kit = await requireOwnedKit(db, profileId, kitId);
  const [elements, shots] = await Promise.all([
    db
      .select({
        id: kitElements.id,
        name: kitElements.name,
        elementType: kitElements.elementType,
        importPurpose: kitElements.importPurpose,
        purposeSource: kitElements.purposeSource,
        pinnedVersionId: kitPins.elementVersionId,
        version: kitElementVersions.versionNumber,
        manifest: kitElementVersions.manifest,
      })
      .from(kitPins)
      .innerJoin(kitElements, eq(kitElements.id, kitPins.elementId))
      .innerJoin(
        kitElementVersions,
        eq(kitElementVersions.assetVersionId, kitPins.elementVersionId)
      )
      .where(
        and(eq(kitPins.kitId, kitId), eq(kitPins.creatorProfileId, profileId))
      )
      .orderBy(asc(kitElements.elementType), asc(kitElements.name)),
    db
      .select({
        id: keptShots.id,
        assetVersionId: keptShots.assetVersionId,
        url: assetVersions.storageUrl,
        keptAt: keptShots.keptAt,
      })
      .from(keptShots)
      .innerJoin(assetVersions, eq(assetVersions.id, keptShots.assetVersionId))
      .where(
        and(
          eq(keptShots.kitId, kitId),
          eq(keptShots.creatorProfileId, profileId)
        )
      )
      .orderBy(desc(keptShots.keptAt))
      .limit(200),
  ]);
  return {
    kit,
    elements: elements.map(element => {
      const manifest = kitElementManifestSchema.safeParse(element.manifest);
      return {
        id: element.id,
        name: element.name,
        elementType: element.elementType,
        importPurpose: element.importPurpose,
        purposeSource: element.purposeSource,
        pinnedVersionId: element.pinnedVersionId,
        version: element.version,
        coverUrl: manifest.success
          ? (manifest.data.element.refs[0]?.url ?? null)
          : null,
      };
    }),
    keptShots: shots.map(shot => ({
      ...shot,
      keptAt: shot.keptAt.toISOString(),
    })),
  };
}
