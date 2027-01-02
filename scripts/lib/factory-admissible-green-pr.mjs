/**
 * Read-only eligibility facts for merge-queue-green-enroll (mirrors existing enroll policy).
 * Metrics and fail-loud guards only; no new loop or dispatch.
 */

import { ADMISSION_BLOCKING_LABELS } from './admission-hold-labels.mjs';
import { hasParkMarker } from './auto-ready-provenance.mjs';

export const GREEN_ENROLL_ADMISSIBLE = Object.freeze([
  'CLEAN',
  'HAS_HOOKS',
  'UNSTABLE',
]);

const BLOCKING = new Set(ADMISSION_BLOCKING_LABELS);

function labelNames(pr) {
  return (pr?.labels?.nodes ?? []).map(row =>
    String(row?.name ?? '').toLowerCase()
  );
}

/**
 * True when this open PR would be admitted on the next enroll sweep (park excluded).
 * @param {object} pr
 * @param {{ repository?: string }} [options]
 */
export function isGreenEnrollEligible(pr, { repository } = {}) {
  if (!pr || String(pr.state ?? 'OPEN').toUpperCase() !== 'OPEN') return false;
  if (String(pr.baseRefName ?? '') !== 'main') return false;
  if (pr.isDraft || pr.isInMergeQueue || pr.isCrossRepository) return false;
  if (hasParkMarker(pr.body)) return false;
  if (!GREEN_ENROLL_ADMISSIBLE.includes(String(pr.mergeStateStatus ?? ''))) {
    return false;
  }
  if (pr.labels?.pageInfo?.hasNextPage) return false;
  const repo = repository ?? pr.head?.repo?.full_name;
  if (repo && pr.head?.repo?.full_name && pr.head.repo.full_name !== repo) {
    return false;
  }
  return !labelNames(pr).some(name => BLOCKING.has(name));
}

/** @param {object[]} prs */
export function countGreenEnrollEligible(prs, options = {}) {
  return (prs ?? []).filter(pr => isGreenEnrollEligible(pr, options)).length;
}
