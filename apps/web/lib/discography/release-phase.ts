import { releaseInstant } from './release-time';

export function phaseForRelease(
  release: {
    releaseDate: string | Date | null;
    revealDate?: string | Date | null;
    releaseTimeZone?: string;
    songCountdown?: boolean;
    metadata?: Record<string, unknown> | null;
  },
  now?: Date
) {
  return determineReleasePhase(
    release.releaseDate,
    release.revealDate,
    now,
    release.releaseTimeZone,
    release.songCountdown === true || release.metadata?.songCountdown === true
  );
}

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
  now = new Date(),
  zone?: string
) {
  if (status === 'draft') return 'draft';
  const delta = date
    ? releaseInstant(date, zone).getTime() - now.getTime()
    : Number.NaN;
  if (!Number.isFinite(delta))
    return status === 'scheduled' ? 'scheduled' : 'released';
  return delta > 0 ? 'scheduled' : 'released';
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
  now?: Date,
  zone?: string,
  songCountdown = false
): 'mystery' | 'revealed' | 'released' {
  const currentTime = now ?? new Date();

  if (!releaseDate) {
    return 'mystery';
  }

  const resolvedReleaseDate = releaseInstant(releaseDate, zone);
  if (Number.isNaN(resolvedReleaseDate.getTime())) {
    return 'mystery';
  }

  if (resolvedReleaseDate <= currentTime) {
    return 'released';
  }

  if (!revealDate) {
    return songCountdown ? 'revealed' : 'mystery';
  }

  const resolvedRevealDate = releaseInstant(revealDate, zone);
  if (
    Number.isNaN(resolvedRevealDate.getTime()) ||
    resolvedRevealDate > currentTime
  ) {
    return 'mystery';
  }

  return 'revealed';
}
