import { splitHeadline } from './changelog-filter-rules.mjs';

/**
 * Declare the announcement art for planned stories no editor has illustrated.
 * Editorial decisions already in the overlay stay untouched.
 *
 * @template {{ entries?: Record<string, unknown> }} Overlay
 * @param {Overlay} overlay
 * @param {Array<{ entryId?: string, summary?: string }>} [stories]
 */
export function declareFallbackArt(overlay, stories = []) {
  const entries = { ...overlay.entries };
  for (const { entryId, summary } of stories) {
    const headline = splitHeadline(summary)?.headline;
    if (!entryId || !headline || Object.hasOwn(entries, entryId)) continue;
    entries[entryId] = { headline, fallback: 'sidebar-announcement' };
  }
  return { ...overlay, entries };
}
