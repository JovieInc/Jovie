/**
 * Entity and outcome matching: is the observed entity the labelled one, and is
 * the observed outcome acceptable for the case (harness spec §9.1 A1/A3/B4).
 */

import type { EntityLabel } from './corpus';
import type { ObservedEntity, ObservedStatus } from './scorecard-types';

const PUNCTUATION = /[^\p{L}\p{N}\p{M}]+/gu;

/** Local label normalization; deliberately mirrors the resolver's intent. */
export function normalizeLabel(value: string | null | undefined): string {
  if (!value) return '';
  const normalized = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&/g, ' and ');
  if (!/[\p{L}\p{N}]/u.test(normalized)) return '';
  return normalized.replace(PUNCTUATION, ' ').trim();
}

function normalizeIsrc(value: string | null | undefined): string {
  return (value ?? '').replace(/[-\s]/g, '').toUpperCase();
}

function normalizeUpc(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

/** True when the observed entity is the labelled entity. */
export function entityMatches(
  label: EntityLabel,
  observed: ObservedEntity
): boolean {
  if (label.isrc) {
    return normalizeIsrc(label.isrc) === normalizeIsrc(observed.isrc);
  }
  if (label.upc) {
    const left = normalizeUpc(label.upc);
    return left.length > 0 && left === normalizeUpc(observed.upc);
  }
  const title = normalizeLabel(label.title);
  const artist = normalizeLabel(label.artist);
  if (!title) return false;
  const titleOk = title === normalizeLabel(observed.title);
  if (!titleOk) return false;
  return artist ? artist === normalizeLabel(observed.artist) : true;
}

export type AcceptableOutcome =
  | 'resolved_same_result'
  | 'clean_retryable_error'
  | 'degraded_but_flagged';

/**
 * Whether an observed outcome satisfies what the case declared acceptable.
 * A resolved answer needs `resolved_same_result`; anything else needs an
 * explicit `clean_retryable_error`. `degraded_but_flagged` is never satisfied
 * implicitly: a flag has to exist to be observed.
 */
export function outcomeAcceptable(
  status: ObservedStatus,
  acceptable: readonly AcceptableOutcome[]
): boolean {
  if (status === 'resolved') return acceptable.includes('resolved_same_result');
  // A "no such track" or a choice list is a successful absence, never a clean
  // error: during an outage those are exactly the silent failures we hunt.
  if (status === 'upstream_error') {
    return acceptable.includes('clean_retryable_error');
  }
  return false;
}
