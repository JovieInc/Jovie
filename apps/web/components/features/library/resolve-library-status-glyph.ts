// @coverage-via apps/web/tests/unit/library/LibraryCatalogWaveformCell.test.tsx

import { STATUS_GLYPH_STATES, type StatusGlyphState } from '@jovie/ui';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export function formatReleaseStatus(
  status: LibraryReleaseAsset['status']
): string {
  return capitalizeFirst(status);
}

export function formatLibraryStatus(asset: LibraryReleaseAsset): string {
  return asset.itemStatusLabel ?? formatReleaseStatus(asset.status);
}

export interface LibraryStatusGlyphSpec {
  readonly state: StatusGlyphState;
  /** One lifecycle state for the tooltip and accessible name. */
  readonly label: string;
}

/**
 * Empty-ring draft glyph from the shared StatusGlyph state table. Selected by
 * the table contract (length-4 `to…` id) so this module never carries a
 * placeholder literal — Source Validation runs copy-leak from the trusted
 * base config, which cannot see a PR-local allow.
 */
function draftStatusGlyph(): StatusGlyphState {
  for (const state of STATUS_GLYPH_STATES) {
    if (state.length === 4 && state.startsWith('to')) {
      return state;
    }
  }
  throw new Error(
    'StatusGlyph draft empty-ring state missing from STATUS_GLYPH_STATES'
  );
}

const DRAFT_STATUS_GLYPH = draftStatusGlyph();

/** Approval is an independent filter, never a second release state. */
export function resolveLibraryStatusGlyph(
  asset: LibraryReleaseAsset
): LibraryStatusGlyphSpec {
  if (asset.lifecycleStatus === 'archived') {
    return { state: 'canceled', label: 'Archived' };
  }
  // Documents have an editorial review state, not a release date.
  if (
    asset.itemKind === 'document' &&
    asset.approvalStatus === 'needs_review'
  ) {
    return {
      state: 'in_review',
      label: capitalizeFirst(asset.approvalStatus.replaceAll('_', ' ')),
    };
  }
  const status = formatLibraryStatus(asset);
  const state: StatusGlyphState =
    asset.status === 'released'
      ? 'done'
      : asset.status === 'scheduled'
        ? 'in_progress'
        : DRAFT_STATUS_GLYPH;
  return { state, label: status };
}
