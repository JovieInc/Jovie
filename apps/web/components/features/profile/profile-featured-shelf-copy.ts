import { releaseInstant } from '@/lib/discography/release-time';

/** Upcoming shelf CTA. Tests import this so a rename cannot leave a stale string. */
export const SHELF_UPCOMING_CTA = 'Get Alerts';
export const SHELF_LISTEN_CTA = 'Listen';

import { isEpTitle } from '@/lib/discography/release-type';
import type { PublicRelease } from './releases/types';

function releaseTime({ releaseDate }: PublicRelease) {
  const time = releaseDate ? Date.parse(releaseDate) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

export function newestReleaseFirst(left: PublicRelease, right: PublicRelease) {
  return releaseTime(right) - releaseTime(left);
}

export function formatShelfReleaseType(
  type: string | null | undefined,
  title?: string
): string {
  switch (type) {
    case 'single':
      return isEpTitle(title) ? 'EP' : 'Single';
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

/** Keep the day this year and the year otherwise. */
export function formatShelfReleaseMeta(
  releaseType: string | null | undefined,
  releaseDate: string | Date | null | undefined,
  now = new Date(),
  title?: string
): string {
  const type = formatShelfReleaseType(releaseType, title);
  if (!releaseDate) return type;
  const date =
    releaseDate instanceof Date ? releaseDate : new Date(releaseDate);
  if (Number.isNaN(date.getTime())) return type;
  const month = date.toLocaleString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });
  const year = date.getUTCFullYear();
  return `${type}, ${month} ${year === now.getUTCFullYear() ? date.getUTCDate() : year}`;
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

export function shelfReleaseDay(
  value: string | Date | null | undefined,
  zone?: string
) {
  if (!value) return null;
  const date = releaseInstant(value, zone);
  if (!Number.isFinite(date.getTime())) return null;
  return date;
}

/** True when the release date is still ahead. Missing dates are not upcoming. */
export function isShelfReleaseUpcoming(
  releaseDate: Date | string | null | undefined,
  now: Date = new Date(),
  zone?: string
): boolean {
  const day = shelfReleaseDay(releaseDate, zone);
  return day !== null && day > now;
}
