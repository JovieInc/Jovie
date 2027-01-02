import { z } from 'zod';
import { YOUTUBE_API_METRIC_PERMISSIONS } from './music-resolver/parity/permissions';
import { findDerivedSpotifyMetricKeys } from './visibility-audit/derived-metrics';

const count = z.int().nonnegative().nullable();
const weekly = z.strictObject({
  now: count,
  priorOldestFirst: z.array(count),
});
const signals = z.strictObject({
  distributor_report: weekly.optional(),
  jovie_clicks: weekly.optional(),
  youtube_views: weekly
    .extend({ includesCreatorViews: z.boolean() })
    .optional(),
  thematic_export: weekly.optional(),
});

const weights = {
  distributor_report: { platform: 'streams', weight: 1 },
  jovie_clicks: { platform: 'clicks', weight: 1 },
  youtube_views: { platform: 'youtube', weight: 2 / 3 },
  thematic_export: { platform: 'creatorVideos', weight: 1 / 3 },
} as const;

type Source = keyof typeof weights;
type Platform = (typeof weights)[Source]['platform'];
export type SongScoreInput = z.input<typeof signals>;

function platformRise(now: number, prior: (number | null)[], weight: number) {
  const known = prior
    .filter(n => n !== null)
    .slice(-8)
    .sort((a, b) => a - b);
  if (known.length < 3) return null;
  const mid = Math.floor(known.length / 2);
  const base =
    known.length % 2 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
  const ratio = (weight * now + 50) / (weight * base + 50);
  return Math.min(25, Math.max(0, 10 * Math.log2(ratio)));
}

export function scoreSong(input: SongScoreInput) {
  if (findDerivedSpotifyMetricKeys(input).length) {
    throw new Error('Spotify API metrics are not permitted in song scores');
  }
  const data = signals.parse(input);
  if (
    data.youtube_views &&
    YOUTUBE_API_METRIC_PERMISSIONS.combinedSongScore !== 'permitted'
  ) {
    throw new Error(
      'YouTube API counts are not permitted in combined song scores'
    );
  }

  let units = 0;
  let rise: number | null = null;
  let risingPlatform: Platform | null = null;
  const unknownPlatforms: Platform[] = [];
  for (const source of Object.keys(weights) as Source[]) {
    const { platform, weight } = weights[source];
    const series = data[source];
    if (!series || series.now === null) {
      unknownPlatforms.push(platform);
      continue;
    }
    if (
      source === 'thematic_export' &&
      data.youtube_views?.includesCreatorViews &&
      data.youtube_views.now !== null
    )
      continue;
    units += weight * series.now;
    const change = platformRise(series.now, series.priorOldestFirst, weight);
    if (change !== null && (rise === null || change > rise)) {
      rise = change;
      risingPlatform = change > 0 ? platform : null;
    }
  }
  const size =
    unknownPlatforms.length === Object.keys(weights).length
      ? null
      : (100 * Math.log10(1 + units)) / Math.log10(1 + 10_000_000);
  return {
    score: size === null ? null : Math.min(100, size + (rise ?? 0)),
    size,
    rise,
    risingPlatform,
    unknownPlatforms,
    weightsVersion: 'v1' as const,
  };
}
