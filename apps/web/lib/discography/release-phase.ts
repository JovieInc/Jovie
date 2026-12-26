const DAY_MS = 86_400_000;

/** Catalog dates are UTC calendar days. Round neither side to the nearest day. */
export function releaseDaysAway(date: Date, now: Date): number {
  return (
    Math.floor(date.getTime() / DAY_MS) - Math.floor(now.getTime() / DAY_MS)
  );
}

/** Stored status defaults to released, including imports with a future date. */
export function catalogReleaseStatus(
  status: string | null,
  date: string | undefined,
  now = new Date()
) {
  if (status === 'draft') return 'draft';
  const days = date ? releaseDaysAway(new Date(date), now) : Number.NaN;
  if (!Number.isFinite(days))
    return status === 'scheduled' ? 'scheduled' : 'released';
  return days > 0 ? 'scheduled' : 'released';
}

/**
 * Determines the current phase of a release based on its dates.
 *
 * Phases:
 * - 'mystery': no public release date, or announce date has not passed
 * - 'revealed': announce date has passed but release date is in the future
 * - 'released': release date has passed
 */
export function determineReleasePhase(
  releaseDate: string | Date | null | undefined,
  revealDate: string | Date | null | undefined,
  now?: Date
): 'mystery' | 'revealed' | 'released' {
  const currentTime = now ?? new Date();

  if (!releaseDate) {
    return 'mystery';
  }

  const resolvedReleaseDate = new Date(releaseDate);
  if (Number.isNaN(resolvedReleaseDate.getTime())) {
    return 'mystery';
  }

  if (resolvedReleaseDate <= currentTime) {
    return 'released';
  }

  if (!revealDate) {
    return 'mystery';
  }

  const resolvedRevealDate = new Date(revealDate);
  if (
    Number.isNaN(resolvedRevealDate.getTime()) ||
    resolvedRevealDate > currentTime
  ) {
    return 'mystery';
  }

  return 'revealed';
}
