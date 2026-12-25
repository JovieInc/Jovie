/**
 * Canonical nav constants for the public profile compact surface.
 *
 * The tab strip lives in the page under the identity header (JOV-17936), so
 * nothing floats over the scroll region. The only bottom reservation left is
 * the safe-area inset under the last row, owned by
 * `--profile-bottom-nav-height` in styles/design-system.css.
 *
 * Spec: docs/public-profile-surface-spec.md §2.6
 */

/**
 * Canonical Tailwind padding class for the bottom of the compact scroll
 * region: the home indicator plus one step of breathing room.
 *
 * Usage:
 *   <div className={`min-h-0 flex-1 ${CONTENT_SAFE_AREA_BOTTOM_PADDING}`} />
 */
export const CONTENT_SAFE_AREA_BOTTOM_PADDING =
  'pb-[var(--profile-bottom-nav-height)]' as const;
