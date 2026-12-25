import 'server-only';

import { randomUUID } from 'node:crypto';
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { keptShotKitVersions, keptShots } from '@/lib/db/schema/kit-library';
import type { LibraryJsonPayload } from '@/lib/db/schema/library-content-graph';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import {
  ensureStack,
  KitLibraryError,
  nextStackVersion,
  requireOwnedElementVersions,
  requireOwnedKit,
  type StoredFile,
} from './kit-library.server';

/**
 * Kit shots (JOV-17677): a generated candidate is a shot stack; region
 * regenerations append versions to it; keeping binds one exact version to
 * its provenance and the element versions it used.
 */

/**
 * A generated candidate enters the kit collection as a new shot stack (v1).
 * Its provenance rides on the version as generated-content evidence until
 * the person keeps it.
 */
export async function addCandidateShot(input: {
  profileId: string;
  actorUserId: string;
  kitId: string;
  file: StoredFile;
  provenance: LibraryJsonPayload;
  elementVersionIds: readonly string[];
}) {
  return runAtomicDbOperation(
    async tx => {
      await requireOwnedKit(tx, input.profileId, input.kitId);
      const versions = await requireOwnedElementVersions(
        tx,
        input.profileId,
        input.elementVersionIds
      );
      const shotId = randomUUID();
      const stackId = await ensureStack(
        tx,
        input.profileId,
        'kept_shot',
        shotId
      );
      const [asset] = await tx
        .insert(assetVersions)
        .values({
          creatorProfileId: input.profileId,
          stackId,
          versionNumber: 1,
          role: 'artwork',
          origin: 'generated',
          ...input.file,
          consentEvidence: {
            kitId: input.kitId,
            elementVersionIds: versions,
            ...input.provenance,
          },
          authorUserId: input.actorUserId,
        })
        .returning({ id: assetVersions.id });
      if (!asset) throw new Error('Shot insert returned no row');
      return { shotId, stackId, assetVersionId: asset.id };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

/** Region regeneration result: appended to the same shot stack, never in place. */
export async function appendShotRevision(
  tx: DbOrTransaction,
  input: {
    profileId: string;
    actorUserId: string;
    baseAssetVersionId: string;
    file: StoredFile;
    evidence: LibraryJsonPayload;
  }
) {
  const [base] = await tx
    .select({
      stackId: assetVersions.stackId,
      consentEvidence: assetVersions.consentEvidence,
    })
    .from(assetVersions)
    .innerJoin(versionStacks, eq(versionStacks.id, assetVersions.stackId))
    .where(
      and(
        eq(assetVersions.id, input.baseAssetVersionId),
        eq(assetVersions.creatorProfileId, input.profileId),
        eq(versionStacks.workType, 'kept_shot')
      )
    )
    .limit(1);
  if (!base) throw new KitLibraryError('shot_not_found', 'Shot not found');
  await tx
    .update(versionStacks)
    .set({ updatedAt: drizzleSql`now()` })
    .where(eq(versionStacks.id, base.stackId));
  const [asset] = await tx
    .insert(assetVersions)
    .values({
      creatorProfileId: input.profileId,
      stackId: base.stackId,
      versionNumber: await nextStackVersion(tx, base.stackId),
      role: 'artwork',
      origin: 'generated',
      ...input.file,
      consentEvidence: {
        ...(base.consentEvidence ?? {}),
        ...input.evidence,
        baseAssetVersionId: input.baseAssetVersionId,
      },
      authorUserId: input.actorUserId,
    })
    .returning({ id: assetVersions.id });
  if (!asset) throw new Error('Shot revision insert returned no row');
  return { stackId: base.stackId, assetVersionId: asset.id };
}

/**
 * Keep one exact shot version: records provenance and the element versions
 * it used. Keeping the same version twice returns the existing kept shot.
 */
export async function keepShotVersion(
  tx: DbOrTransaction,
  input: {
    profileId: string;
    actorUserId: string;
    kitId: string;
    assetVersionId: string;
  }
) {
  const [existing] = await tx
    .select({ id: keptShots.id })
    .from(keptShots)
    .where(
      and(
        eq(keptShots.assetVersionId, input.assetVersionId),
        eq(keptShots.creatorProfileId, input.profileId)
      )
    )
    .limit(1);
  if (existing) return { keptShotId: existing.id, created: false };

  const [shot] = await tx
    .select({
      stackId: assetVersions.stackId,
      consentEvidence: assetVersions.consentEvidence,
      versionNumber: assetVersions.versionNumber,
    })
    .from(assetVersions)
    .innerJoin(versionStacks, eq(versionStacks.id, assetVersions.stackId))
    .where(
      and(
        eq(assetVersions.id, input.assetVersionId),
        eq(assetVersions.creatorProfileId, input.profileId),
        eq(versionStacks.workType, 'kept_shot')
      )
    )
    .limit(1);
  if (!shot) throw new KitLibraryError('shot_not_found', 'Shot not found');
  const evidence = (shot.consentEvidence ?? {}) as {
    kitId?: unknown;
    elementVersionIds?: unknown;
  };
  if (evidence.kitId !== input.kitId)
    throw new KitLibraryError('shot_not_found', 'Shot not found');
  const versionIds = await requireOwnedElementVersions(
    tx,
    input.profileId,
    Array.isArray(evidence.elementVersionIds)
      ? evidence.elementVersionIds.map(String)
      : []
  );

  const [kept] = await tx
    .insert(keptShots)
    .values({
      creatorProfileId: input.profileId,
      kitId: input.kitId,
      stackId: shot.stackId,
      assetVersionId: input.assetVersionId,
      provenance: { ...evidence, shotVersion: shot.versionNumber },
      keptBy: input.actorUserId,
    })
    .returning({ id: keptShots.id });
  if (!kept) throw new Error('Kept shot insert returned no row');
  if (versionIds.length > 0) {
    await tx.insert(keptShotKitVersions).values(
      versionIds.map(elementVersionId => ({
        creatorProfileId: input.profileId,
        keptShotId: kept.id,
        elementVersionId,
      }))
    );
  }
  return { keptShotId: kept.id, created: true };
}
