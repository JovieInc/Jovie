import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import type {
  WorkRef,
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import { formatDuration } from '@/lib/utils/formatDuration';

/** Same shape the versions API accepts (zod `z.uuid()`, RFC 9562). */
const WORK_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Rows shown before the Show All toggle. */
export const FILE_VERSIONS_COLLAPSED_COUNT = 3;

/**
 * The version stack a Work row reads. Releases use their release id (as the
 * Files panel does for artwork uploads); audio rows are recordings. Merch,
 * video, image and document rows have no stack, and ids that are not uuids
 * (fixtures, provider ids) return null so no request is made.
 */
export function workRefForAsset(
  asset: Pick<LibraryReleaseAsset, 'id' | 'itemKind' | 'source'>
): WorkRef | null {
  const kind = asset.itemKind ?? 'release';
  let workType: WorkRef['workType'] | null = null;
  if (kind === 'release') workType = 'release';
  else if (kind === 'audio') workType = 'recording';
  if (!workType) return null;
  const workId =
    workType === 'recording' && asset.source?.provider === 'discography'
      ? asset.source.canonicalId
      : asset.id;
  return WORK_ID_PATTERN.test(workId) ? { workType, workId } : null;
}

export interface FileVersionStemRow {
  readonly id: string;
  readonly label: string;
  readonly fileName: string;
  readonly duration: string | null;
}

export interface FileVersionRow {
  readonly id: string;
  /** "v3 · Master" */
  readonly label: string;
  readonly fileName: string;
  readonly marker: 'Master' | 'Current' | null;
  readonly duration: string | null;
  readonly stems: readonly FileVersionStemRow[];
}

function titleCase(value: string): string {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function durationLabel(version: WorkVersionView): string | null {
  return version.durationMs && version.durationMs > 0
    ? formatDuration(version.durationMs)
    : null;
}

/**
 * Display rows for a stack, newest first. Only a real stack shows history:
 * legacy-only or empty works return no rows, so a lone implicit v1 never
 * appears.
 */
export function fileVersionRows(
  view: WorkVersionStackView | null | undefined
): readonly FileVersionRow[] {
  if (view?.source !== 'stack') return [];
  return view.groups.map(({ version, children }) => {
    let marker: FileVersionRow['marker'] = null;
    if (version.isMaster) marker = 'Master';
    else if (version.isDefault) marker = 'Current';
    return {
      id: version.id,
      label: `v${version.versionNumber} · ${titleCase(version.role)}`,
      fileName: version.fileName,
      marker,
      duration: durationLabel(version),
      stems: children.map(stem => ({
        id: stem.id,
        label: stem.stemLabel?.trim() || 'Stem',
        fileName: stem.fileName,
        duration: durationLabel(stem),
      })),
    };
  });
}
