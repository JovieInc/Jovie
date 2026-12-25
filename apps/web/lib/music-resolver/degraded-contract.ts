/**
 * Public `degraded` sources and reasons. The CLI copies these constants.
 * A clean no-match is an omitted link, not an entry here.
 */
export const MUSIC_DEGRADED_SOURCES = [
  'apple_music',
  'deezer',
  'musicbrainz',
  'spotify',
] as const;

export type MusicDegradedSource = (typeof MUSIC_DEGRADED_SOURCES)[number];

export const MUSIC_DEGRADED_REASONS = [
  'unavailable',
  'timeout',
  'rate_limited',
  'stale',
] as const;

export type MusicDegradedReason = (typeof MUSIC_DEGRADED_REASONS)[number];
