// Catalog resolution paths for the PR visual capture router: book discovery,
// Library work versions, merch phrase selection, the music resolver waterfall
// and Jovie Link create/read. Data in, data out, no markup.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const CONTENT_CATALOG_FILES = [
  // Book discovery: catalog fetchers, pure parsers, author matching, ISBN math
  // and store URL building. No caller renders it yet; the book smart link page
  // that does is its own surface.
  'apps/web/lib/book-discovery/__fixtures__/quiet-advantage.ts',
  'apps/web/lib/book-discovery/author-match.ts',
  'apps/web/lib/book-discovery/discover.ts',
  'apps/web/lib/book-discovery/isbn.ts',
  'apps/web/lib/book-discovery/sources.ts',
  'apps/web/lib/book-discovery/store-links.ts',
  'apps/web/lib/book-discovery/types.ts',
  // Work Files panel attach-elsewhere helpers: pure functions moved out of
  // LibraryFilesPanel.tsx, which renders their result and carries the capture.
  'apps/web/components/features/library/library-attach-elsewhere.ts',
  // Add Version rules and its browser upload (hash, length, blob, POST): the
  // LibraryAddVersion row renders their result and carries the Work capture.
  'apps/web/components/features/library/library-add-version-upload.ts',
  'apps/web/components/features/library/library-add-version.ts',
  // Merch phrase choice: wearability scoring, catalog source candidates and the
  // chat tool that picks one. No component; the shirt mockups are attached to
  // the PR as evidence instead.
  'apps/web/lib/chat/tools/merch-tools.ts',
  'apps/web/lib/merch/phrase-wearability.ts',
  'apps/web/lib/merch/source-candidates.ts',
  // Smart link catalog sources: data only (JOV-16519).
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
  // Public Jovie Link create/read/reuse (JOV-7663, JOV-16517): JSON create
  // route, Drizzle table, and store/principal/resolve helpers. The /l/[code]
  // and claim pages own paint; their route suites + create-read-reuse proof
  // certify behavior.
  'apps/web/app/api/links/route.ts',
  'apps/web/lib/db/schema/smart-links.ts',
  'apps/web/lib/smart-link-mvp/contract.ts',
  'apps/web/lib/smart-link-mvp/page-metadata.ts',
  'apps/web/lib/smart-link-mvp/principal.ts',
  'apps/web/lib/smart-link-mvp/resolve.ts',
  'apps/web/lib/smart-link-mvp/store.ts',
];
