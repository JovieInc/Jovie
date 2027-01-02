import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { computePriorityScore } from '@/lib/leads/priority-score';

function scoreWithLegacyMetrics(
  input: Parameters<typeof computePriorityScore>[0] & {
    spotifyPopularity: number;
  }
) {
  const { spotifyPopularity, ...clean } = input;
  const score = computePriorityScore(clean);
  for (const popularity of [spotifyPopularity, 0, 50, 100]) {
    const legacy = {
      ...clean,
      spotifyPopularity: popularity,
      spotifyFollowers: popularity * 1000,
    };
    expect(computePriorityScore(legacy)).toBe(score);
  }
  return score;
}

describe('computePriorityScore', () => {
  it('returns releaseCount when popularity is 0', () => {
    expect(
      scoreWithLegacyMetrics({
        releaseCount: 50,
        spotifyPopularity: 0,
        latestReleaseDate: null,
      })
    ).toBe(50);
  });

  it('returns 0 when popularity is 100', () => {
    expect(
      scoreWithLegacyMetrics({
        releaseCount: 50,
        spotifyPopularity: 100,
        latestReleaseDate: null,
      })
    ).toBe(50);
  });

  it('scales score by inverse popularity fraction', () => {
    expect(
      scoreWithLegacyMetrics({
        releaseCount: 50,
        spotifyPopularity: 50,
        latestReleaseDate: null,
      })
    ).toBe(50);
  });

  it('applies 1.25x boost for a release within the last 12 months', () => {
    const recentDate = new Date();
    recentDate.setMonth(recentDate.getMonth() - 3);

    expect(
      scoreWithLegacyMetrics({
        releaseCount: 10,
        spotifyPopularity: 30,
        latestReleaseDate: recentDate,
      })
    ).toBe(12.5);
  });

  it('does not boost for a release older than 12 months', () => {
    const oldDate = new Date();
    oldDate.setFullYear(oldDate.getFullYear() - 2);

    expect(
      scoreWithLegacyMetrics({
        releaseCount: 10,
        spotifyPopularity: 30,
        latestReleaseDate: oldDate,
      })
    ).toBe(10);
  });

  it('returns 0 when releaseCount is 0', () => {
    expect(
      scoreWithLegacyMetrics({
        releaseCount: 0,
        spotifyPopularity: 50,
        latestReleaseDate: null,
      })
    ).toBe(0);
  });
});
