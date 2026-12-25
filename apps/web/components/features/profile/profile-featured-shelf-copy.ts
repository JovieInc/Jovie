import type { PublicRelease } from './releases/types';

function releaseTime({ releaseDate }: PublicRelease) {
  const time = releaseDate ? Date.parse(releaseDate) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

export function newestReleaseFirst(left: PublicRelease, right: PublicRelease) {
  return releaseTime(right) - releaseTime(left);
}

/** Copy helpers for the phone featured shelf (JOV-17949). */

export function formatShelfReleaseType(
  type: string | null | undefined
): string {
  switch (type) {
    case 'single':
      return 'Single';
    case 'ep':
      return 'EP';
    case 'album':
      return 'Album';
    case 'compilation':
      return 'Compilation';
    case 'live':
      return 'Live';
    case 'mixtape':
      return 'Mixtape';
    case 'music_video':
      return 'Video';
    default:
      return 'Release';
  }
}

/** "Single, December 12" — type plus month and day, no year. */
export function formatShelfReleaseMeta(
  releaseType: string | null | undefined,
  releaseDate: string | Date | null | undefined
): string {
  const type = formatShelfReleaseType(releaseType);
  if (!releaseDate) return type;
  const date =
    releaseDate instanceof Date ? releaseDate : new Date(releaseDate);
  if (Number.isNaN(date.getTime())) return type;
  const month = date.toLocaleString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });
  return `${type}, ${month} ${date.getUTCDate()}`;
}

export function formatSongReleaseYear(
  releaseDate: string | null | undefined
): string | null {
  if (!releaseDate) return null;
  const date = new Date(releaseDate);
  if (Number.isNaN(date.getTime())) return null;
  return date.getUTCFullYear().toString();
}

/** Long shelf titles drop to 19px so they can wrap to three lines. */
export function isLongShelfTitle(title: string): boolean {
  return title.trim().length > 18;
}

/** True when the release date is still ahead. Missing dates are not upcoming. */
export function isShelfReleaseUpcoming(
  releaseDate: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!releaseDate) return false;
  const date =
    releaseDate instanceof Date ? releaseDate : new Date(releaseDate);
  return !Number.isNaN(date.getTime()) && date.getTime() > now.getTime();
}
