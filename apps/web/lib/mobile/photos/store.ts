import 'server-only';

import { randomUUID } from 'node:crypto';
import { del, put } from '@vercel/blob';
import { and, count, desc, sql as drizzleSql, eq, exists } from 'drizzle-orm';
import { privateBlobOptions } from '@/lib/blob/private-store';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import {
  libraryPhotos,
  libraryPhotoVerdicts,
} from '@/lib/db/schema/library-photos';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import type { PhotoApprovalMeta, PhotoVerdict } from './contract';

export interface PhotoOwner {
  userId: string;
  profileId: string;
}

type PhotoTx = Parameters<Parameters<typeof runAtomicDbOperation>[0]>[0];

function withOwner<T>(
  owner: PhotoOwner,
  operation: (tx: PhotoTx) => Promise<T>
) {
  return runAtomicDbOperation(operation, {
    actorId: owner.userId,
    retry: 'never',
    isolationLevel: 'read committed',
  });
}

async function findApproval(
  tx: PhotoTx,
  profileId: string,
  editedSha256: string
) {
  const [row] = await tx
    .select({ assetId: libraryPhotos.id, versionId: assetVersions.id })
    .from(libraryPhotos)
    .innerJoin(
      assetVersions,
      and(
        eq(assetVersions.stackId, libraryPhotos.id),
        eq(assetVersions.creatorProfileId, libraryPhotos.creatorProfileId),
        eq(assetVersions.versionNumber, 2)
      )
    )
    .where(
      and(
        eq(libraryPhotos.creatorProfileId, profileId),
        eq(libraryPhotos.editedSha256, editedSha256)
      )
    )
    .limit(1);
  return (
    row && { ...row, approvalStatus: 'approved' as const, duplicate: true }
  );
}

async function removeAttempt(keys: string[], token: string) {
  try {
    await del(keys, { token });
  } catch (error) {
    await captureError('Private photo upload cleanup failed', error);
  }
}

export async function approveMobilePhoto(
  owner: PhotoOwner,
  meta: PhotoApprovalMeta,
  photos: { original: Buffer; edited: Buffer }
) {
  const prior = await withOwner(owner, tx =>
    findApproval(tx, owner.profileId, meta.editedSha256)
  );
  if (prior) return prior;

  const assetId = randomUUID();
  const originalVersionId = randomUUID();
  const versionId = randomUUID();
  const prefix = `library/photos/${owner.profileId}/${assetId}`;
  const options = {
    ...(await privateBlobOptions()),
    contentType: 'image/jpeg',
    addRandomSuffix: false,
  } as const;
  const keys: [string, string] = [
    `${prefix}/original.jpg`,
    `${prefix}/edited.jpg`,
  ];
  const [original, edited] = await Promise.allSettled([
    put(keys[0], photos.original, options),
    put(keys[1], photos.edited, options),
  ]);
  if (original.status === 'rejected' || edited.status === 'rejected') {
    await removeAttempt(keys, options.token);
    const failure = [original, edited].find(
      result => result.status === 'rejected'
    );
    throw new Error('Private photo storage write failed', {
      cause: failure?.reason,
    });
  }

  // Keep the blobs on an ambiguous transaction failure. A committed version may
  // already reference them, and a client retry will look up the durable result.
  let mayHaveCommitted = false;
  const result = await withOwner(owner, async tx => {
    const [claim] = await tx
      .insert(libraryPhotos)
      .values({
        id: assetId,
        creatorProfileId: owner.profileId,
        editedSha256: meta.editedSha256,
        metadata: meta,
      })
      .onConflictDoNothing({
        target: [libraryPhotos.creatorProfileId, libraryPhotos.editedSha256],
      })
      .returning({ id: libraryPhotos.id });

    if (!claim) {
      const existing = await findApproval(
        tx,
        owner.profileId,
        meta.editedSha256
      );
      if (!existing)
        throw new Error('Photo approval has no committed edit version');
      return existing;
    }

    await tx.insert(versionStacks).values({
      id: assetId,
      workId: assetId,
      workType: 'photo',
      creatorProfileId: owner.profileId,
    });

    const version = (
      blob: typeof original.value,
      fileName: string,
      sizeBytes: number
    ) => ({
      creatorProfileId: owner.profileId,
      stackId: assetId,
      storageKey: blob.pathname,
      storageUrl: blob.url,
      mimeType: 'image/jpeg',
      fileName,
      sizeBytes,
      authorUserId: owner.userId,
    });
    await tx.insert(assetVersions).values([
      {
        ...version(original.value, 'original.jpg', photos.original.length),
        id: originalVersionId,
        versionNumber: 1,
        role: 'other',
        origin: 'recorded',
        checksumSha256: meta.originalSha256,
      },
      {
        ...version(edited.value, 'edited.jpg', photos.edited.length),
        id: versionId,
        versionNumber: 2,
        role: 'edit',
        origin: 'generated',
        parentVersionId: originalVersionId,
        checksumSha256: meta.editedSha256,
      },
    ]);

    await tx.insert(libraryAssetApprovalStatuses).values({
      creatorProfileId: owner.profileId,
      assetId,
      itemKind: 'photo',
      approvalStatus: 'approved',
      profileVisibility: 'hidden',
    });
    mayHaveCommitted = true;
    return {
      assetId,
      versionId,
      approvalStatus: 'approved' as const,
      duplicate: false,
    };
  }).catch(async error => {
    if (!mayHaveCommitted) await removeAttempt(keys, options.token);
    throw error;
  });
  if (result.duplicate) await removeAttempt(keys, options.token);
  return result;
}

export async function recordPhotoVerdicts(
  owner: PhotoOwner,
  items: PhotoVerdict[]
) {
  if (!items.length) return 0;
  const inserted = await withOwner(owner, tx =>
    tx
      .insert(libraryPhotoVerdicts)
      .values(
        items.map(item => ({ ...item, creatorProfileId: owner.profileId }))
      )
      .onConflictDoNothing({
        target: [
          libraryPhotoVerdicts.creatorProfileId,
          libraryPhotoVerdicts.clientAssetKey,
          libraryPhotoVerdicts.decidedAt,
        ],
      })
      .returning({ id: libraryPhotoVerdicts.id })
  );
  return inserted.length;
}

function approvedPhoto(profileId: string) {
  return and(
    eq(libraryAssetApprovalStatuses.creatorProfileId, profileId),
    eq(
      libraryAssetApprovalStatuses.assetId,
      drizzleSql`${libraryPhotos.id}::text`
    ),
    eq(libraryAssetApprovalStatuses.itemKind, 'photo'),
    eq(libraryAssetApprovalStatuses.approvalStatus, 'approved')
  );
}

function ownedProfile(tx: PhotoTx, owner: PhotoOwner) {
  return exists(
    tx
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.id, owner.profileId),
          eq(creatorProfiles.userId, owner.userId)
        )
      )
  );
}

const PHOTO_PAGE_SIZE = 24;

export async function listApprovedPhotos(owner: PhotoOwner, cursor?: string) {
  return withOwner(owner, async tx => {
    const scope = and(
      eq(libraryPhotos.creatorProfileId, owner.profileId),
      ownedProfile(tx, owner)
    );
    // Retain pagination if the anchor is revoked between page requests.
    const [anchor] = cursor
      ? await tx
          .select({
            createdAt: drizzleSql<string>`${libraryPhotos.createdAt}::text`,
          })
          .from(libraryPhotos)
          .where(and(scope, eq(libraryPhotos.id, cursor)))
      : [];
    const rows =
      cursor && !anchor
        ? []
        : await tx
            .select({
              assetId: libraryPhotos.id,
              versionId: assetVersions.id,
              originalVersionId: assetVersions.parentVersionId,
              metadata: libraryPhotos.metadata,
            })
            .from(libraryPhotos)
            .innerJoin(
              libraryAssetApprovalStatuses,
              approvedPhoto(owner.profileId)
            )
            .innerJoin(
              assetVersions,
              and(
                eq(assetVersions.stackId, libraryPhotos.id),
                eq(assetVersions.creatorProfileId, owner.profileId),
                eq(assetVersions.versionNumber, 2)
              )
            )
            .where(
              and(
                scope,
                anchor
                  ? drizzleSql`(${libraryPhotos.createdAt}, ${libraryPhotos.id}) < (${anchor.createdAt}::timestamptz, ${cursor}::uuid)`
                  : undefined
              )
            )
            .orderBy(desc(libraryPhotos.createdAt), desc(libraryPhotos.id))
            .limit(PHOTO_PAGE_SIZE + 1);

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const [addedToday] = await tx
      .select({ total: count() })
      .from(libraryPhotos)
      .innerJoin(libraryAssetApprovalStatuses, approvedPhoto(owner.profileId))
      .where(
        and(
          scope,
          drizzleSql`${libraryPhotos.createdAt} >= ${today.toISOString()}::timestamptz`
        )
      );

    const photos = rows.slice(0, PHOTO_PAGE_SIZE).map(row => ({
      assetId: row.assetId,
      versionId: row.versionId,
      originalVersionId: row.originalVersionId,
      capturedAt: row.metadata.capturedAt,
      editSummary: {
        engine: row.metadata.edit.engine,
        filters: row.metadata.edit.filters.map(filter => filter.name),
      },
    }));
    return {
      photos,
      addedToday: addedToday?.total ?? 0,
      nextCursor:
        rows.length > PHOTO_PAGE_SIZE ? (photos.at(-1)?.assetId ?? null) : null,
    };
  });
}

export async function revokeApprovedPhoto(owner: PhotoOwner, assetId: string) {
  await withOwner(owner, async tx => {
    await tx
      .update(libraryAssetApprovalStatuses)
      .set({ approvalStatus: 'archived', updatedAt: new Date() })
      .where(
        and(
          eq(libraryAssetApprovalStatuses.creatorProfileId, owner.profileId),
          eq(libraryAssetApprovalStatuses.assetId, assetId),
          eq(libraryAssetApprovalStatuses.itemKind, 'photo'),
          eq(libraryAssetApprovalStatuses.approvalStatus, 'approved'),
          ownedProfile(tx, owner)
        )
      );
  });
}
export async function findOwnedPhotoVersion(
  owner: PhotoOwner,
  versionId: string
) {
  const [row] = await withOwner(owner, tx =>
    tx
      .select({ storageKey: assetVersions.storageKey })
      .from(assetVersions)
      .innerJoin(
        libraryPhotos,
        and(
          eq(assetVersions.stackId, libraryPhotos.id),
          eq(assetVersions.creatorProfileId, libraryPhotos.creatorProfileId)
        )
      )
      .innerJoin(libraryAssetApprovalStatuses, approvedPhoto(owner.profileId))
      .where(
        and(
          ownedProfile(tx, owner),
          eq(assetVersions.id, versionId),
          eq(libraryPhotos.creatorProfileId, owner.profileId)
        )
      )
      .limit(1)
  );
  return row;
}
