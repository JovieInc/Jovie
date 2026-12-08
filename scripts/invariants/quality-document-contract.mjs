// Product limits and coverage for the required document journeys. The registry
// can tighten these limits while retaining the same measurement endpoint.
export const documentLimits = new Map([
  ['library-document.cold-open', { target: 1000, ceiling: 1000, strict: true }],
  ['library-document.warm-open', { target: 200, ceiling: 200 }],
  ['library-document.input', { target: 16, ceiling: 50 }],
  ['library-document.save-feedback', { target: 100, ceiling: 100 }],
  ['library-document.cached-discovery', { target: 50, ceiling: 50 }],
]);

/** Evaluate one timing boundary without rounding or treating missing data as zero. */
export function meetsQualityTimingLimit(value, limit, boundary) {
  if (!Number.isFinite(value) || value < 0) return null;
  return boundary === 'exclusive' ? value < limit : value <= limit;
}

export function validateDocumentMetric(contract, limits, errors) {
  const { id, dimensions, certification, lastKnownGood } = contract;
  const timing = dimensions?.responsiveness;
  for (const [field, boundary, limit] of [
    ['targetMs', 'targetBoundary', limits.target],
    ['hardFloorMs', 'hardFloorBoundary', limits.ceiling],
  ]) {
    if (
      !['exclusive', 'inclusive'].includes(timing?.[boundary]) ||
      meetsQualityTimingLimit(timing?.[field], limit, 'inclusive') !== true ||
      (limits.strict &&
        timing?.[field] === limit &&
        timing?.[boundary] !== 'exclusive')
    ) {
      errors.push(`${id}: invalid or relaxed timing limit: ${field}`);
    }
  }

  const correctness = dimensions?.correctness;
  if (
    correctness?.maximumFailures !== 0 ||
    typeof correctness?.hardFloor !== 'string' ||
    !correctness.hardFloor.trim()
  ) {
    errors.push(`${id}: correctness requires a zero-failure invariant`);
  }

  if (
    certification?.status !== 'unqualified' ||
    lastKnownGood?.baseline !== null ||
    lastKnownGood?.evidence !== null ||
    lastKnownGood?.certifiedAt !== null ||
    Object.values(dimensions ?? {}).some(
      dimension => dimension.observed?.value !== null
    )
  ) {
    errors.push(`${id}: source registration requires unqualified evidence`);
  }
}
