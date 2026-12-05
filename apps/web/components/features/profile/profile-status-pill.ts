import { FRESH_RELEASE_DAYS } from '@/lib/profile/one-right-thing/engine';
import type { TourDateViewModel } from '@/lib/tour-dates/types';

const DAY_MS = 86_400_000;

export interface ProfileStatusPill {
  readonly kind: 'tour' | 'release' | 'alerts';
  readonly label:
    | 'Upcoming Events'
    | 'New Release'
    | 'Latest Release'
    | 'Alerts On'
    | 'Alerts Ready';
}

/**
 * "New Release" only while the release is new: dated in the future, or out
 * for at most FRESH_RELEASE_DAYS, the same window the profile engine uses to
 * lead with a fresh release (TRU-06). Older releases read "Latest Release".
 */
export function isNewRelease(
  releaseDate: Date | string | null | undefined,
  now: Date
): boolean {
  if (!releaseDate) return false;
  const releasedAt = new Date(releaseDate).getTime();
  if (Number.isNaN(releasedAt)) return false;
  return now.getTime() - releasedAt <= FRESH_RELEASE_DAYS * DAY_MS;
}

export function resolveStatusPill(params: {
  readonly nextShow: TourDateViewModel | null;
  readonly latestVisibleRelease: {
    readonly releaseDate: Date | string | null;
  } | null;
  readonly isSubscribed: boolean;
  readonly now: Date;
}): ProfileStatusPill {
  const { nextShow, latestVisibleRelease, isSubscribed, now } = params;

  if (nextShow) {
    return { kind: 'tour', label: 'Upcoming Events' };
  }

  if (latestVisibleRelease) {
    return {
      kind: 'release',
      label: isNewRelease(latestVisibleRelease.releaseDate, now)
        ? 'New Release'
        : 'Latest Release',
    };
  }

  return {
    kind: 'alerts',
    label: isSubscribed ? 'Alerts On' : 'Alerts Ready',
  };
}
