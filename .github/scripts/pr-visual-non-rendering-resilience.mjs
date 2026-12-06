// Spotify outage resilience (sign-up import retry, claim reach hold) and the
// pure claim/payment/proof records beside them.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const SPOTIFY_RESILIENCE_FILES = [
  // Spotify outage resilience: the sign-up import retry and the claim reach
  // hold. Queue jobs, the drain cron and server actions whose only UI-facing
  // change is the message returned in the existing verification-pending state.
  'apps/web/app/api/cron/process-ingestion-jobs/route.ts',
  'apps/web/app/app/(shell)/dashboard/releases/actions.ts',
  'apps/web/app/onboarding/actions/connect-spotify.ts',
  'apps/web/lib/claim/claim-verification.server.ts',
  // Pure claim/payment/proof records; their transition tests prove behavior.
  'apps/web/lib/claim/claim-verification.ts',
  'apps/web/lib/claim/reach-hold.ts',
  'apps/web/lib/claim/reach-recheck-queue.server.ts',
  'apps/web/lib/claim/reach-recheck.server.ts',
  'apps/web/lib/ingestion/jobs/open-retry-job.ts',
  'apps/web/lib/ingestion/jobs/spotify-import-retry.ts',
  'apps/web/lib/ingestion/processor.ts',
  'apps/web/lib/ingestion/scheduler.ts',
  'apps/web/lib/onboarding/spotify-import-retry.ts',
];
