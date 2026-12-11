// Server-only ingestion flows: no route renders them, and their unit suites
// drive the extraction and hardened-downloader paths directly (Tim-221).
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const INGESTION_FLOW_FILES = [
  'apps/web/lib/ingestion/flows/avatar-hosting.ts',
  'apps/web/lib/ingestion/flows/profile-creation.ts',
  'apps/web/lib/ingestion/flows/social-platform-flow.ts',
  'apps/web/lib/ingestion/flows/social-platform-ingest.ts',
];
