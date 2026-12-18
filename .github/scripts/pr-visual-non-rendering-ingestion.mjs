// Avatar import and enrichment network and storage code use functional checks.
export const INGESTION_BACKEND_FILES = [
  'apps/web/app/onboarding/actions/avatar.ts',
  'apps/web/lib/ai/tools/safe-fetch-public-html.ts',
  'apps/web/lib/blob-inspection.ts',
  'apps/web/lib/ingestion/avatar/http-client.ts',
  'apps/web/lib/ingestion/avatar/network-safety.ts',
  'apps/web/lib/ingestion/safe-fetch.ts',
  'apps/web/lib/ingestion/strategies/base/fetch.ts',
  'apps/web/lib/services/album-art/storage.ts',
];

// Server-only ingestion flows: no route renders them, and their unit suites
// drive the extraction and hardened-downloader paths directly (Tim-221).
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const INGESTION_FLOW_FILES = [
  'apps/web/lib/ingestion/flows/avatar-hosting.ts',
  'apps/web/lib/ingestion/flows/profile-creation.ts',
  'apps/web/lib/ingestion/flows/social-platform-flow.ts',
  'apps/web/lib/ingestion/flows/social-platform-ingest.ts',
];
