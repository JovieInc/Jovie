import 'server-only';

import { and, sql as drizzleSql, eq, isNull, max } from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { UnauthorizedSessionError } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db/errors';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { discogReleases, discogReleaseTracks } from '@/lib/db/schema/content';
import {
  assetVersions,
  versionStacks,
} from '@/lib/db/schema/library-version-stacks';
import {
  buildWorkVersionStackView,
  hasLegacyFiles,
  isMasterEligible,
  isReleaseAlreadyReleased,
  isValidParent,
  MAX_VERSIONS_PER_STACK,
  nextVersionNumber,
  type StoredAssetVersion,
  type StoredVersionStack,
  type WorkRef,
  WorkVersionError,
  type WorkVersionStackView,
  type WorkVersionView,
} from './version-stacks';
import {
  type AssetVersionFields,
  assetVersionFieldsSchema,
  type MarkMasterInput,
  markMasterInputSchema,
  workRefSchema,
} from './version-stacks-contract';
import {
  lockStack,
  readOwnedLegacyFiles,
  readStack,
  readStackVersions,
  STORED_VERSION_COLUMNS,
} from './version-stacks-store.server';

/**
 * Server read/write layer for Work version stacks (JOV-9226).
 *
 * Reads follow the library convention (owner-scoped queries on `db`). Writes
 * run in `runAtomicDbOperation` as the authenticated user, so RLS, the
 * one-stack-per-work unique index, the per-stack version-number unique index
 * and the immutability/master triggers all apply inside one transaction.
 */

/** Same exact-profile check as the private creator document routes. */
export async function requireWorkVersionAccess(input: {
  readonly userId: string;
  readonly profileId: string;
}): Promise<void> {
  const access = await getExactProfileAccess(db, input.userId, input.profileId);
  if (!access.ok) throw new UnauthorizedSessionError();
}

/**
 * Versions for one work, newest first. A work with no stack reads its
 * legacy URL columns as an implicit v1, so public reads never change.
 */
export async function listWorkVersions(
  profileId: string,
  workRef: WorkRef
): Promise<WorkVersionStackView> {
  const work = workRefSchema.parse(workRef);
  const legacy = await readOwnedLegacyFiles(db, profileId, work);
  if (!legacy) {
    throw new WorkVersionError('work_not_found', 'Work not found');
  }
  const stack = await readStack(db, profileId, work);
  const versions = stack ? await readStackVersions(db, stack.id) : [];
  return buildWorkVersionStackView({ work, stack, versions, legacy });
}

export interface CreateAssetVersionInput extends AssetVersionFields {
  readonly profileId: string;
  readonly actorUserId: string;
  readonly work: WorkRef;
  /** Blob pathname. Bound to exactly one version, forever. */
  readonly storageKey: string;
  readonly storageUrl: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly peaksRef?: string | null;
}

export interface CreateAssetVersionResult {
  readonly created: boolean;
  readonly version: WorkVersionView;
}

function viewOf(
  stack: StoredVersionStack,
  row: StoredAssetVersion,
  work: WorkRef
) {
  const view = buildWorkVersionStackView({
    work,
    stack,
    versions: [row],
    legacy: null,
  });
  const version = view.versions[0];
  if (!version) throw new Error('Asset version view was empty');
  return version;
}

/**
 * Append vN to the work's stack, creating the stack on first use. Requires a
 * checksum and never rewrites a row: a re-drop of the same bytes returns the
 * existing version, and a storage key already bound to a version is refused.
 */
export async function createAssetVersion(
  input: CreateAssetVersionInput
): Promise<CreateAssetVersionResult> {
  const work = workRefSchema.parse(input.work);
  const fields = assetVersionFieldsSchema.parse(input);
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    throw new TypeError('Asset version size must be a positive integer');
  }

  try {
    return await runAtomicDbOperation(
      async tx => {
        const legacy = await readOwnedLegacyFiles(tx, input.profileId, work);
        if (!legacy) {
          throw new WorkVersionError('work_not_found', 'Work not found');
        }
        await tx
          .insert(versionStacks)
          .values({
            creatorProfileId: input.profileId,
            workType: work.workType,
            workId: work.workId,
          })
          .onConflictDoNothing({
            target: [
              versionStacks.creatorProfileId,
              versionStacks.workType,
              versionStacks.workId,
            ],
          });
        const stack = await lockStack(tx, input.profileId, work);
        if (!stack) throw new Error('Version stack was not created');

        const [duplicate] = await tx
          .select(STORED_VERSION_COLUMNS)
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.stackId, stack.id),
              eq(assetVersions.checksumSha256, fields.checksumSha256),
              eq(assetVersions.role, fields.role),
              fields.stemLabel
                ? eq(assetVersions.stemLabel, fields.stemLabel)
                : isNull(assetVersions.stemLabel),
              fields.parentVersionId
                ? eq(assetVersions.parentVersionId, fields.parentVersionId)
                : isNull(assetVersions.parentVersionId)
            )
          )
          .limit(1);
        if (duplicate) {
          return { created: false, version: viewOf(stack, duplicate, work) };
        }

        if (fields.parentVersionId) {
          const [parent] = await tx
            .select({
              parentVersionId: assetVersions.parentVersionId,
              role: assetVersions.role,
            })
            .from(assetVersions)
            .where(
              and(
                eq(assetVersions.stackId, stack.id),
                eq(assetVersions.id, fields.parentVersionId)
              )
            )
            .limit(1);
          if (!isValidParent(parent)) {
            throw new WorkVersionError(
              'parent_invalid',
              'Stems attach to a top-level version of the same work'
            );
          }
        }

        const [current] = await tx
          .select({
            latest: max(assetVersions.versionNumber),
            count: drizzleSql<number>`count(*)::int`,
          })
          .from(assetVersions)
          .where(eq(assetVersions.stackId, stack.id));
        if ((current?.count ?? 0) >= MAX_VERSIONS_PER_STACK) {
          throw new WorkVersionError(
            'stack_full',
            `A work holds at most ${MAX_VERSIONS_PER_STACK} versions`
          );
        }
        const legacyCountsAsV1 =
          hasLegacyFiles(legacy) && (current?.latest ?? null) === null;
        const [row] = await tx
          .insert(assetVersions)
          .values({
            creatorProfileId: input.profileId,
            stackId: stack.id,
            versionNumber: nextVersionNumber(
              current?.latest ?? null,
              legacyCountsAsV1
            ),
            role: fields.role,
            stemLabel: fields.stemLabel ?? null,
            parentVersionId: fields.parentVersionId ?? null,
            origin: fields.origin,
            checksumSha256: fields.checksumSha256,
            storageKey: input.storageKey,
            storageUrl: input.storageUrl,
            fileName: input.fileName,
            mimeType: input.mimeType,
            sizeBytes: input.sizeBytes,
            durationMs: fields.durationMs ?? null,
            loudnessLufs:
              fields.loudnessLufs == null
                ? null
                : fields.loudnessLufs.toFixed(2),
            peaksRef: input.peaksRef ?? null,
            consentEvidence: fields.consentEvidence ?? null,
            licenseEvidence: fields.licenseEvidence ?? null,
            authorUserId: input.actorUserId,
          })
          .returning(STORED_VERSION_COLUMNS);
        if (!row) throw new Error('Asset version insert returned no row');
        return { created: true, version: viewOf(stack, row, work) };
      },
      { actorId: input.actorUserId, retry: 'serialization' }
    );
  } catch (error) {
    if (isUniqueViolation(error, 'asset_versions_storage_key_unique')) {
      throw new WorkVersionError(
        'storage_key_in_use',
        'This file is already stored as a version'
      );
    }
    throw error;
  }
}

export interface MarkMasterResult {
  readonly changed: boolean;
  readonly versionId: string;
  readonly releaseId: string;
}

/**
 * Point the stack's release-scoped master at one version. The database
 * writes the audit row (`asset_version_events`) in the same transaction.
 * Changing the master of an already released release needs confirmReleased.
 */
export async function markMaster(
  input: MarkMasterInput & {
    readonly profileId: string;
    readonly actorUserId: string;
    readonly now?: Date;
  }
): Promise<MarkMasterResult> {
  const parsed = markMasterInputSchema.parse(input);
  const work: WorkRef = { workType: parsed.workType, workId: parsed.workId };
  const now = input.now ?? new Date();

  return runAtomicDbOperation(
    async tx => {
      const [release] = await tx
        .select({
          id: discogReleases.id,
          status: discogReleases.status,
          releaseDate: discogReleases.releaseDate,
        })
        .from(discogReleases)
        .where(
          and(
            eq(discogReleases.id, parsed.releaseId),
            eq(discogReleases.creatorProfileId, input.profileId),
            isNull(discogReleases.deletedAt)
          )
        )
        .limit(1);
      if (!release) {
        throw new WorkVersionError('release_not_found', 'Release not found');
      }
      if (work.workType === 'release' && work.workId !== release.id) {
        throw new WorkVersionError(
          'release_mismatch',
          'A release master belongs to that release'
        );
      }
      if (work.workType === 'recording') {
        const [placement] = await tx
          .select({ id: discogReleaseTracks.id })
          .from(discogReleaseTracks)
          .where(
            and(
              eq(discogReleaseTracks.releaseId, release.id),
              eq(discogReleaseTracks.recordingId, work.workId)
            )
          )
          .limit(1);
        if (!placement) {
          throw new WorkVersionError(
            'release_mismatch',
            'This recording is not on that release'
          );
        }
      }

      const stack = await lockStack(tx, input.profileId, work);
      if (!stack) {
        throw new WorkVersionError('version_not_found', 'Version not found');
      }
      const [version] = await tx
        .select({
          parentVersionId: assetVersions.parentVersionId,
          role: assetVersions.role,
        })
        .from(assetVersions)
        .where(
          and(
            eq(assetVersions.stackId, stack.id),
            eq(assetVersions.id, parsed.versionId)
          )
        )
        .limit(1);
      if (!version) {
        throw new WorkVersionError('version_not_found', 'Version not found');
      }
      if (!isMasterEligible(version)) {
        throw new WorkVersionError(
          'master_ineligible',
          'Only a top-level audio version can be the master'
        );
      }
      if (
        stack.masterVersionId === parsed.versionId &&
        stack.masterReleaseId === release.id
      ) {
        return {
          changed: false,
          versionId: parsed.versionId,
          releaseId: release.id,
        };
      }
      if (isReleaseAlreadyReleased(release, now) && !parsed.confirmReleased) {
        throw new WorkVersionError(
          'confirm_required',
          'This release is already out. Confirm to change its master'
        );
      }

      await tx
        .update(versionStacks)
        .set({
          masterVersionId: parsed.versionId,
          masterReleaseId: release.id,
          masterMarkedBy: input.actorUserId,
          masterMarkedAt: now,
          updatedAt: now,
        })
        .where(eq(versionStacks.id, stack.id));
      return {
        changed: true,
        versionId: parsed.versionId,
        releaseId: release.id,
      };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}
