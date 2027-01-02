import { determineReleasePhase } from '@/lib/discography/release-phase';
import { trackSmartLinkRequiresFutureAccess } from '@/lib/discography/track-smart-link-access';
import type { ReleaseViewModel } from '@/lib/discography/types';

/** Soft cap: show a "request higher limit" banner, not a hard lock. */
export const SMART_LINK_SOFT_CAP = 100;

export type SmartLinkLockReason = 'scheduled' | 'cap';
export const SCHEDULED_SMART_LINK_LOCK_LABEL = 'Smart link not public yet';

export interface SmartLinkGating {
  readonly lockReasons: Map<string, SmartLinkLockReason>;
  readonly futureTrackLockedIds: Set<string>;
  readonly releasedCount: number;
  readonly unreleasedCount: number;
}

export function computeSmartLinkGating(
  rows: readonly ReleaseViewModel[],
  smartLinksLimit: number | null | undefined,
  canAccessFutureReleases: boolean
): SmartLinkGating {
  const now = new Date();
  const released: ReleaseViewModel[] = [];
  let unreleasedCount = 0;
  const reasons = new Map<string, SmartLinkLockReason>();
  const futureTrackLockedIds = new Set<string>();

  for (const release of rows) {
    const releaseTime = release.releaseDate
      ? new Date(release.releaseDate).getTime()
      : 0;
    if (releaseTime > now.getTime()) {
      unreleasedCount++;
      if (
        release.isPublicLink === false ||
        determineReleasePhase(release.releaseDate, release.revealDate, now) ===
          'mystery'
      ) {
        reasons.set(release.id, 'scheduled');
      }
      if (
        trackSmartLinkRequiresFutureAccess(
          release.releaseDate,
          canAccessFutureReleases,
          now.getTime()
        )
      ) {
        futureTrackLockedIds.add(release.id);
      }
    } else {
      released.push(release);
    }
  }

  if (smartLinksLimit) {
    released.sort((a, b) => {
      const dateA = a.releaseDate ? new Date(a.releaseDate).getTime() : 0;
      const dateB = b.releaseDate ? new Date(b.releaseDate).getTime() : 0;
      return dateA - dateB;
    });
    for (const release of released.slice(smartLinksLimit)) {
      reasons.set(release.id, 'cap');
    }
  }

  return {
    lockReasons: reasons,
    futureTrackLockedIds,
    releasedCount: released.length,
    unreleasedCount,
  };
}
