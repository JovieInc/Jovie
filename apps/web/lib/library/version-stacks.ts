import type {
  AssetVersionOrigin,
  AssetVersionRole,
  VersionStackWorkType,
} from '@/lib/db/schema/library-version-stacks';

/**
 * Version stack rules for Work (JOV-9226). Pure: no I/O, so the version
 * number, immutability, one-master and legacy implicit-v1 rules are unit
 * tested here and enforced again by the database (migration 0186).
 */

/** Abuse limit: versions one stack may hold (No Unlimited Anything). */
export const MAX_VERSIONS_PER_STACK = 500;

/** Roles a release-scoped master may point at (top-level audio only). */
export const MASTER_ELIGIBLE_ROLES = [
  'master',
  'mix',
  'edit',
  'instrumental',
  'acapella',
] as const satisfies readonly AssetVersionRole[];

/** Roles the audio blob route accepts in phase A. */
export const AUDIO_VERSION_ROLES = [
  'master',
  'mix',
  'stem',
  'instrumental',
  'acapella',
  'edit',
] as const satisfies readonly AssetVersionRole[];

export type VersionMediaKind = 'audio' | 'artwork' | 'video' | 'document';

export interface WorkRef {
  readonly workType: VersionStackWorkType;
  readonly workId: string;
}

export interface WorkVersionView {
  readonly id: string;
  readonly versionNumber: number;
  readonly role: AssetVersionRole;
  readonly kind: VersionMediaKind;
  readonly stemLabel: string | null;
  readonly parentVersionId: string | null;
  readonly origin: AssetVersionOrigin;
  readonly fileName: string;
  readonly mimeType: string | null;
  readonly sizeBytes: number | null;
  readonly durationMs: number | null;
  readonly storageUrl: string;
  readonly checksumSha256: string | null;
  readonly authorUserId: string | null;
  readonly createdAt: string | null;
  /** True for a legacy URL column shown as v1; it has no stack row. */
  readonly implicit: boolean;
  readonly isMaster: boolean;
  readonly isDefault: boolean;
}

export interface WorkVersionGroup {
  readonly version: WorkVersionView;
  readonly children: readonly WorkVersionView[];
}

export interface WorkVersionStackView {
  readonly work: WorkRef;
  readonly stackId: string | null;
  readonly source: 'stack' | 'legacy' | 'empty';
  /** Newest first. */
  readonly versions: readonly WorkVersionView[];
  /** Top-level versions, newest first, each with its stems. */
  readonly groups: readonly WorkVersionGroup[];
  readonly master: {
    readonly versionId: string;
    readonly releaseId: string;
    readonly markedAt: string | null;
  } | null;
}

/** Stored row shape the read model consumes (subset of `asset_versions`). */
export interface StoredAssetVersion {
  readonly id: string;
  readonly versionNumber: number;
  readonly role: AssetVersionRole;
  readonly stemLabel: string | null;
  readonly parentVersionId: string | null;
  readonly origin: AssetVersionOrigin;
  readonly checksumSha256: string;
  readonly storageUrl: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly durationMs: number | null;
  readonly authorUserId: string | null;
  readonly createdAt: Date;
}

export interface StoredVersionStack {
  readonly id: string;
  readonly masterVersionId: string | null;
  readonly masterReleaseId: string | null;
  readonly masterMarkedAt: Date | null;
}

/** Legacy URL columns that stand in as v1 when no stack row holds v1. */
export interface LegacyWorkFiles {
  readonly audioUrl: string | null;
  readonly audioFormat: string | null;
  readonly durationMs: number | null;
  readonly artworkUrl: string | null;
}

export class WorkVersionError extends Error {
  constructor(
    readonly code:
      | 'work_not_found'
      | 'stack_full'
      | 'parent_invalid'
      | 'storage_key_in_use'
      | 'version_not_found'
      | 'master_ineligible'
      | 'release_not_found'
      | 'release_mismatch'
      | 'confirm_required',
    message: string
  ) {
    super(message);
    this.name = 'WorkVersionError';
  }
}

export function kindForRole(
  role: AssetVersionRole,
  mimeType: string | null
): VersionMediaKind {
  if (role === 'artwork') return 'artwork';
  if (role === 'video') return 'video';
  if (role === 'document') return 'document';
  if (role !== 'other') return 'audio';
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('image/')) return 'artwork';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

export function hasLegacyFiles(legacy: LegacyWorkFiles | null): boolean {
  return Boolean(legacy?.audioUrl || legacy?.artworkUrl);
}

/**
 * Next version number in a stack. Legacy URL columns already count as v1, so
 * the first stored upload on a work with legacy files becomes v2 and the
 * original file keeps its place in the history.
 */
export function nextVersionNumber(
  maxStoredVersion: number | null,
  legacyCountsAsV1: boolean
): number {
  const floor = legacyCountsAsV1 ? 1 : 0;
  return Math.max(maxStoredVersion ?? 0, floor) + 1;
}

/** Parents are top-level, non-stem versions of the same stack. */
export function isValidParent(
  parent: Pick<StoredAssetVersion, 'parentVersionId' | 'role'> | undefined
): boolean {
  return Boolean(
    parent && parent.parentVersionId === null && parent.role !== 'stem'
  );
}

export function isMasterEligible(
  version: Pick<StoredAssetVersion, 'parentVersionId' | 'role'>
): boolean {
  return (
    version.parentVersionId === null &&
    (MASTER_ELIGIBLE_ROLES as readonly AssetVersionRole[]).includes(
      version.role
    )
  );
}

/**
 * A release counts as released once its status says so or a scheduled date
 * has passed. Conservative on purpose: changing the master of a live release
 * needs an explicit confirm.
 */
export function isReleaseAlreadyReleased(
  release: { readonly status: string; readonly releaseDate: Date | null },
  now: Date
): boolean {
  if (release.status === 'released') return true;
  return (
    release.status === 'scheduled' &&
    release.releaseDate !== null &&
    release.releaseDate.getTime() <= now.getTime()
  );
}

function legacyFileName(url: string, fallback: string): string {
  try {
    const { pathname } = new URL(url, 'https://media.invalid');
    const segment = pathname.split('/').filter(Boolean).pop() ?? '';
    return decodeURIComponent(segment).trim() || fallback;
  } catch {
    return fallback;
  }
}

function implicitVersions(
  work: WorkRef,
  legacy: LegacyWorkFiles
): WorkVersionView[] {
  const base = {
    versionNumber: 1,
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded' as const,
    sizeBytes: null,
    checksumSha256: null,
    authorUserId: null,
    createdAt: null,
    implicit: true,
    isMaster: false,
    isDefault: false,
  };
  const versions: WorkVersionView[] = [];
  if (legacy.audioUrl) {
    versions.push({
      ...base,
      id: `implicit:audio:${work.workId}`,
      role: 'master',
      kind: 'audio',
      fileName: legacyFileName(legacy.audioUrl, 'Audio'),
      mimeType: legacy.audioFormat,
      durationMs: legacy.durationMs,
      storageUrl: legacy.audioUrl,
    });
  }
  if (legacy.artworkUrl) {
    versions.push({
      ...base,
      id: `implicit:artwork:${work.workId}`,
      role: 'artwork',
      kind: 'artwork',
      fileName: legacyFileName(legacy.artworkUrl, 'Artwork'),
      mimeType: null,
      durationMs: null,
      storageUrl: legacy.artworkUrl,
    });
  }
  return versions;
}

/**
 * Read model for one work. Stored versions win; legacy URL columns appear as
 * an implicit v1 only while no stored row is v1, so public reads of those
 * columns never change. Latest top-level version per media kind is the
 * default; stems hang under their parent and are never a default.
 */
export function buildWorkVersionStackView(input: {
  readonly work: WorkRef;
  readonly stack: StoredVersionStack | null;
  readonly versions: readonly StoredAssetVersion[];
  readonly legacy: LegacyWorkFiles | null;
}): WorkVersionStackView {
  const { work, stack, legacy } = input;
  const master =
    stack?.masterVersionId && stack.masterReleaseId
      ? {
          versionId: stack.masterVersionId,
          releaseId: stack.masterReleaseId,
          markedAt: stack.masterMarkedAt?.toISOString() ?? null,
        }
      : null;

  const stored: WorkVersionView[] = input.versions.map(row => ({
    id: row.id,
    versionNumber: row.versionNumber,
    role: row.role,
    kind: kindForRole(row.role, row.mimeType),
    stemLabel: row.stemLabel,
    parentVersionId: row.parentVersionId,
    origin: row.origin,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    durationMs: row.durationMs,
    storageUrl: row.storageUrl,
    checksumSha256: row.checksumSha256,
    authorUserId: row.authorUserId,
    createdAt: row.createdAt.toISOString(),
    implicit: false,
    isMaster: master?.versionId === row.id,
    isDefault: false,
  }));

  const hasStoredV1 = stored.some(version => version.versionNumber === 1);
  const all = [
    ...stored,
    ...(legacy && !hasStoredV1 ? implicitVersions(work, legacy) : []),
  ].sort(
    (a, b) =>
      b.versionNumber - a.versionNumber ||
      Number(a.implicit) - Number(b.implicit)
  );

  const defaults = new Map<VersionMediaKind, string>();
  for (const version of all) {
    if (version.parentVersionId !== null || version.role === 'stem') continue;
    if (!defaults.has(version.kind)) defaults.set(version.kind, version.id);
  }
  const versions = all.map(version =>
    defaults.get(version.kind) === version.id
      ? { ...version, isDefault: true }
      : version
  );

  const childrenByParent = new Map<string, WorkVersionView[]>();
  for (const version of versions) {
    if (!version.parentVersionId) continue;
    const siblings = childrenByParent.get(version.parentVersionId) ?? [];
    siblings.push(version);
    childrenByParent.set(version.parentVersionId, siblings);
  }
  const groups = versions
    .filter(version => version.parentVersionId === null)
    .map(version => ({
      version,
      children: (childrenByParent.get(version.id) ?? []).sort(
        (a, b) =>
          (a.stemLabel ?? '').localeCompare(b.stemLabel ?? '') ||
          a.versionNumber - b.versionNumber
      ),
    }));

  let source: WorkVersionStackView['source'] = 'empty';
  if (stored.length > 0) source = 'stack';
  else if (versions.length > 0) source = 'legacy';

  return {
    work,
    stackId: stack?.id ?? null,
    source,
    versions,
    groups,
    master,
  };
}
