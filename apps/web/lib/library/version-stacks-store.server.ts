import 'server-only';

import { and, asc, desc, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
} from '@/lib/db/schema/content';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import {
  type LegacyWorkFiles,
  MAX_VERSIONS_PER_STACK,
  type StoredAssetVersion,
  type StoredVersionStack,
  type WorkRef,
} from './version-stacks';

/**
 * Owner-scoped queries shared by the version stack read and write layers.
 * Every helper takes the handle it runs on, so write paths keep all reads
 * inside their atomic transaction.
 */

export const STORED_VERSION_COLUMNS = {
  id: assetVersions.id,
  versionNumber: assetVersions.versionNumber,
  role: assetVersions.role,
  stemLabel: assetVersions.stemLabel,
  parentVersionId: assetVersions.parentVersionId,
  origin: assetVersions.origin,
  checksumSha256: assetVersions.checksumSha256,
  storageUrl: assetVersions.storageUrl,
  fileName: assetVersions.fileName,
  mimeType: assetVersions.mimeType,
  sizeBytes: assetVersions.sizeBytes,
  durationMs: assetVersions.durationMs,
  authorUserId: assetVersions.authorUserId,
  createdAt: assetVersions.createdAt,
} as const;

/**
 * Legacy URL columns for an owned work, or null when the work is not the
 * profile's. Release audio comes from its first track, the same recording
 * the release audio confirm route writes.
 */
export async function readOwnedLegacyFiles(
  handle: DbOrTransaction,
  profileId: string,
  work: WorkRef
): Promise<LegacyWorkFiles | null> {
  if (work.workType === 'recording') {
    const [recording] = await handle
      .select({
        audioUrl: discogRecordings.audioUrl,
        previewUrl: discogRecordings.previewUrl,
        audioFormat: discogRecordings.audioFormat,
        durationMs: discogRecordings.durationMs,
      })
      .from(discogRecordings)
      .where(
        and(
          eq(discogRecordings.id, work.workId),
          eq(discogRecordings.creatorProfileId, profileId)
        )
      )
      .limit(1);
    if (!recording) return null;
    return {
      audioUrl: recording.audioUrl ?? recording.previewUrl,
      audioFormat: recording.audioFormat,
      durationMs: recording.durationMs,
      artworkUrl: null,
    };
  }

  const [release] = await handle
    .select({ artworkUrl: discogReleases.artworkUrl })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.id, work.workId),
        eq(discogReleases.creatorProfileId, profileId),
        isNull(discogReleases.deletedAt)
      )
    )
    .limit(1);
  if (!release) return null;
  const [primary] = await handle
    .select({
      audioUrl: discogRecordings.audioUrl,
      previewUrl: discogRecordings.previewUrl,
      audioFormat: discogRecordings.audioFormat,
      durationMs: discogRecordings.durationMs,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogRecordings,
      eq(discogRecordings.id, discogReleaseTracks.recordingId)
    )
    .where(
      and(
        eq(discogReleaseTracks.releaseId, work.workId),
        eq(discogRecordings.creatorProfileId, profileId)
      )
    )
    .orderBy(discogReleaseTracks.discNumber, discogReleaseTracks.trackNumber)
    .limit(1);
  return {
    audioUrl: primary?.audioUrl ?? primary?.previewUrl ?? null,
    audioFormat: primary?.audioFormat ?? null,
    durationMs: primary?.durationMs ?? null,
    artworkUrl: release.artworkUrl,
  };
}

const STACK_COLUMNS = {
  id: versionStacks.id,
  masterVersionId: versionStacks.masterVersionId,
  masterReleaseId: versionStacks.masterReleaseId,
  masterMarkedAt: versionStacks.masterMarkedAt,
} as const;

function stackWhere(profileId: string, work: WorkRef) {
  return and(
    eq(versionStacks.creatorProfileId, profileId),
    eq(versionStacks.workType, work.workType),
    eq(versionStacks.workId, work.workId)
  );
}

export async function readStack(
  handle: DbOrTransaction,
  profileId: string,
  work: WorkRef
): Promise<StoredVersionStack | null> {
  const [stack] = await handle
    .select(STACK_COLUMNS)
    .from(versionStacks)
    .where(stackWhere(profileId, work))
    .limit(1);
  return stack ?? null;
}

/**
 * Write-lock the stack by touching it. Under SERIALIZABLE a concurrent writer
 * on the same stack then fails with 40001 and is replayed whole, so two drops
 * can never compute the same next version number.
 */
export async function lockStack(
  tx: DbOrTransaction,
  profileId: string,
  work: WorkRef
): Promise<StoredVersionStack | null> {
  const [stack] = await tx
    .update(versionStacks)
    .set({ updatedAt: drizzleSql`now()` })
    .where(stackWhere(profileId, work))
    .returning(STACK_COLUMNS);
  return stack ?? null;
}

export async function readStackVersions(
  handle: DbOrTransaction,
  stackId: string
): Promise<StoredAssetVersion[]> {
  return handle
    .select(STORED_VERSION_COLUMNS)
    .from(assetVersions)
    .where(eq(assetVersions.stackId, stackId))
    .orderBy(desc(assetVersions.versionNumber), asc(assetVersions.id))
    .limit(MAX_VERSIONS_PER_STACK);
}
