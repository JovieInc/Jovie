import type { ReleaseViewModel } from '@/lib/discography/types';

function releaseDateMs(release: ReleaseViewModel): number | null {
  if (!release.releaseDate) return null;
  const ms = Date.parse(release.releaseDate);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Rank groups: 0 upcoming, 1 undated drafts, 2 already out, 3 out with no
 * date. Scheduled releases count as upcoming even without a date.
 */
function releaseRank(release: ReleaseViewModel, nowMs: number): number {
  const ms = releaseDateMs(release);
  if (release.status === 'scheduled' || (ms !== null && ms > nowMs)) return 0;
  if (ms === null) return release.status === 'draft' ? 1 : 3;
  return 2;
}

/**
 * One releases list order (JOV-17987): what comes out next sits on top, soonest
 * first, then undated drafts, then everything already out, newest first.
 * Stable for equal keys, so server order breaks ties.
 */
export function orderReleasesForList<T extends ReleaseViewModel>(
  releases: readonly T[],
  nowMs: number = Date.now()
): T[] {
  return releases
    .map((release, index) => ({
      release,
      index,
      rank: releaseRank(release, nowMs),
      ms: releaseDateMs(release),
    }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.ms !== null && b.ms !== null && a.ms !== b.ms) {
        return a.rank === 0 ? a.ms - b.ms : b.ms - a.ms;
      }
      if (a.ms !== b.ms) return a.ms === null ? 1 : -1;
      return a.index - b.index;
    })
    .map(entry => entry.release);
}
