// Discography operations return catalog data; the consuming UI has its own capture routes.
export const DISCOGRAPHY_DATA_FILES = [
  // Provider catalog import and release SQL writes (JOV-14403).
  'apps/web/lib/discography/apple-music-catalog.ts',
  'apps/web/lib/discography/apple-music-import.ts',
  'apps/web/lib/discography/spotify-import.ts',
  // All-skip verdict for a Spotify catalog: a boolean over the import result,
  // no markup (TIM-240).
  'apps/web/lib/discography/spotify-import-skip.ts',
  'apps/web/lib/discography/spotify-release-identity.server.ts',
  // Provider ISRC lookups and smart link catalog sources: data only (JOV-16519).
  'apps/web/lib/discography/provider-links.ts',
  'apps/web/lib/discography/queries.ts',
  // Track-tag write and readback for the Library inspector (JOV-16722).
  'apps/web/app/app/(shell)/dashboard/releases/track-tag-actions.ts',
  'apps/web/lib/discography/release-track-loader.ts',
];
