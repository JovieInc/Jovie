/**
 * Shared app table/list row contract (JOV-14762).
 *
 * Every UnifiedTable row and shell list row that follows the catalog pattern
 * (media · title · meta · numeric · actions) must use these tokens so vertical
 * centers, media boxes, and hover action slots stay identical across surfaces.
 */

import { TABLE_ROW_MODES, type TableRowMode } from '../table.styles';

/**
 * Fixed media boxes for row icons/artwork.
 * `dense` matches TABLE_ROW_MODES.dense contentHeight (24).
 * `compact` / `list` stay available for shell/list callers that are not on
 * UnifiedTable rowMode (Audience 44px / #26833 uses shell `standard`/`list`
 * media — do not collapse those to dense here).
 */
export const APP_TABLE_MEDIA_SIZE = {
  dense: 24,
  compact: 28,
  list: 32,
} as const satisfies Record<'dense' | 'compact' | 'list', number>;

export type AppTableMediaSize =
  (typeof APP_TABLE_MEDIA_SIZE)[keyof typeof APP_TABLE_MEDIA_SIZE];

/** Map UnifiedTable rowMode → media box. Sole table mode today is dense. */
export function appTableMediaSizeForRowMode(
  mode: TableRowMode | undefined
): AppTableMediaSize {
  if (mode === 'dense') return APP_TABLE_MEDIA_SIZE.dense;
  // No other TABLE_ROW_MODES yet (#26833 may add list/standard). Default to
  // dense so we never invent a competing operator height in this PR.
  return APP_TABLE_MEDIA_SIZE.dense;
}

export function appTableRowHeightForMode(
  mode: TableRowMode | undefined
): number {
  if (!mode) return TABLE_ROW_MODES.dense.rowHeight;
  return TABLE_ROW_MODES[mode].rowHeight;
}

/**
 * Stable cell content host: flex + items-center so media/text share one
 * vertical center. Fallback `h-8`/`max-h-8` matches dense rows; when the
 * row sits under `[data-table-row-mode]`, system-b-app.css overrides height
 * via `--table-cell-content-height` on `[data-table-cell-content=stable]`.
 */
export const APP_TABLE_CELL_CONTENT_CLASSNAME =
  'flex h-8 max-h-8 min-w-0 items-center overflow-hidden leading-none [&>*]:max-w-full';
/** Single-line text cell: one line-height. Callers add truncate as needed. */
export const APP_TABLE_TEXT_CLASSNAME =
  'block min-w-0 text-app font-caption leading-none text-primary-token';

/** Secondary/meta text in the same row. */
export const APP_TABLE_META_TEXT_CLASSNAME =
  'block min-w-0 text-2xs leading-none text-tertiary-token';

/** Numeric columns: right-aligned tabular figures. */
export const APP_TABLE_NUMERIC_CLASSNAME =
  'block w-full truncate text-right text-2xs leading-none tabular-nums text-tertiary-token';
/** Fixed square host for artwork/icons — size via inline style or Tailwind. */
export const APP_TABLE_MEDIA_CLASSNAME =
  'relative inline-flex shrink-0 items-center justify-center overflow-hidden';

/** Marker attribute for CI alignment + ratchet. */
export const APP_TABLE_ROW_ATTR = 'data-app-table-row' as const;
export const APP_TABLE_CELL_ATTR = 'data-app-table-cell' as const;
