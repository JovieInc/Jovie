// Music catalog matching and resolution.
export const MUSIC_FILES = [
  'apps/web/app/api/dsp/catalog-scan/route.ts',
  'apps/web/app/api/dsp/matches/[id]/confirm/route.ts',
  'apps/web/app/api/link/[id]/route.ts',
  // Distributor coverage source metadata is read only by the DSP unit test.
  'apps/web/lib/dsp-coverage/distributor-stores.json',
  // MusicBrainz client and 503 retry policy emit no markup. The provider
  // and retry unit suites prove the lookup behavior (JOV-18005).
  'apps/web/lib/dsp-enrichment/providers/musicbrainz-recording-url.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz-retry.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz.ts',
  // Smart link catalog sources: data only (JOV-16519).
  'apps/web/lib/music-resolver/catalog-url-isrc.ts',
  'apps/web/lib/music-resolver/in-house-contracts.ts',
  'apps/web/lib/music-resolver/in-house-sources.ts',
  'apps/web/lib/music-resolver/in-house.ts',
  'apps/web/lib/music-resolver/match-confidence.ts',
  'apps/web/lib/music-resolver/track-name-match.ts',
  'apps/web/lib/music-resolver/version-classifier.ts',
  'apps/web/lib/music-resolver/waterfall/adapters.ts',
  'apps/web/lib/music-resolver/waterfall/identity.ts',
  'apps/web/lib/music-resolver/waterfall/metadata.ts',
  'apps/web/lib/music-resolver/waterfall/public-http.ts',
  'apps/web/lib/music-resolver/waterfall/runner.ts',
  // YouTube sync classifies intake metadata before storage and release linking.
  // The classifier and sync unit suites prove this server-side behavior.
  'apps/web/lib/youtube-library/classify.ts',
  // Audio upload matching and ISRC/query parsing (JOV-16718) compute data
  // before any UI receives it. The matcher and parser unit suites cover them.
  'apps/web/lib/audio/match-audio-upload.ts',
  'apps/web/lib/smart-link-mvp/parse-input.ts',
  'apps/web/lib/youtube-library/isrc.ts',
];
