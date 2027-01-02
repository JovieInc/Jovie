import { afterEach, describe, expect, it, vi } from 'vitest';
import * as permissions from './music-resolver/parity/permissions';
import { scoreSong } from './song-score';

function week(now: number | null, base = now) {
  return { now, priorOldestFirst: [base, base, base] };
}

function streams(now: number, base = now) {
  return scoreSong({ distributor_report: week(now, base) });
}

function youtube(now: number | null, base = now) {
  return { ...week(now, base), includesCreatorViews: false };
}

function allowSyntheticYoutube() {
  vi.spyOn(
    permissions,
    'YOUTUBE_API_METRIC_PERMISSIONS',
    'get'
  ).mockReturnValue({
    ...permissions.YOUTUBE_API_METRIC_PERMISSIONS,
    combinedSongScore: 'permitted',
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('recording score v1', () => {
  it('ranks a YouTube breakout above the same flat song', () => {
    allowSyntheticYoutube();
    const up = scoreSong({ youtube_views: youtube(1500, 150) });
    const flat = scoreSong({ youtube_views: youtube(1500) });
    expect(up.score).toBeGreaterThan(Number(flat.score));
    expect(up.risingPlatform).toBe('youtube');
    expect(up.size).toBeCloseTo(
      (100 * Math.log10(1001)) / Math.log10(10_000_001)
    );
  });

  it('ranks that breakout above larger flat streams', () => {
    allowSyntheticYoutube();
    expect(
      scoreSong({ youtube_views: youtube(1500, 150) }).score
    ).toBeGreaterThan(Number(streams(5000).score));
  });

  it('credits streams and takes only the largest rise', () => {
    const up = scoreSong({
      distributor_report: week(150, 50),
      jovie_clicks: week(60, 50),
    });
    expect(up.risingPlatform).toBe('streams');
    expect(up.rise).toBe(10);
    expect(up.score).toBe(Number(up.size) + 10);
    expect(streams(150, 50).risingPlatform).toBe('streams');
  });

  it('reports missing platforms but not known zeroes', () => {
    expect(
      scoreSong({ distributor_report: week(null), jovie_clicks: week(0) })
    ).toMatchObject({
      unknownPlatforms: ['streams', 'youtube', 'creatorVideos'],
      score: 0,
    });
  });

  it('does not penalize an unknown relative to zero', () => {
    allowSyntheticYoutube();
    const withViews = (now: number | null) =>
      scoreSong({ jovie_clicks: week(80), youtube_views: youtube(now) });
    expect(withViews(null).score).toBe(withViews(0).score);
  });

  it('has no score without data', () => {
    expect(scoreSong({})).toEqual({
      size: null,
      rise: null,
      score: null,
      risingPlatform: null,
      unknownPlatforms: ['streams', 'clicks', 'youtube', 'creatorVideos'],
      weightsVersion: 'v1',
    });
  });

  it('dampens growth from one to nine plays', () => {
    expect(streams(9, 1).rise).toBeCloseTo(2.102, 2);
    expect(streams(9, 1).score).toBeLessThan(Number(streams(1000).score));
  });

  it('needs three known previous weeks to claim rise', () => {
    const result = scoreSong({
      jovie_clicks: { now: 500, priorOldestFirst: [0, null, 2] },
    });
    expect(result.rise).toBeNull();
    expect(result.score).toBe(result.size);
  });

  it('ignores middle gaps but never fills the latest week', () => {
    const priorOldestFirst = [100, null, 100, 100];
    const clicks = (now: number | null) =>
      scoreSong({ jovie_clicks: { now, priorOldestFirst } });
    expect(clicks(100).rise).toBe(0);
    expect(clicks(null).unknownPlatforms).toContain('clicks');
    expect(clicks(null).score).toBeNull();
  });

  it('reduces only size on a fall', () => {
    const fall = streams(10, 100);
    expect(fall.size).toBeLessThan(Number(streams(100).size));
    expect(fall).toMatchObject({
      rise: 0,
      score: fall.size,
      risingPlatform: null,
    });
  });

  it('caps a spike at 25 and the total at 100', () => {
    expect(streams(10_000_000, 1)).toMatchObject({ rise: 25, score: 100 });
  });

  it('can rise from creator videos alone', () => {
    const result = scoreSong({ thematic_export: week(450, 150) });
    expect(result).toMatchObject({
      risingPlatform: 'creatorVideos',
      rise: 10,
      size: streams(150).size,
    });
  });

  it('rejects Spotify API popularity even alongside allowed data', () => {
    const input = { spotify_popularity: 75, distributor_report: week(10) };
    expect(() => scoreSong(input)).toThrow(/Spotify API/);
  });

  it('rejects YouTube API counts under the actual combined-score permission', () => {
    expect(() =>
      scoreSong({ youtube_views: youtube(40), jovie_clicks: week(2) })
    ).toThrow(/YouTube API/);
  });

  it('uses the median of the latest eight known weeks', () => {
    const priorOldestFirst = [999, 10, null, 20, 30, 40, 60, 70, 80, 90];
    expect(
      scoreSong({ jovie_clicks: { now: 150, priorOldestFirst } }).rise
    ).toBe(10);
  });

  it('counts creator views only once when included in a total', () => {
    allowSyntheticYoutube();
    const youtube_views = { ...youtube(150), includesCreatorViews: true };
    const result = scoreSong({ youtube_views, thematic_export: week(100, 1) });
    expect(result.size).toBe(streams(100).size);
    expect(result.rise).toBe(0);
  });
});
