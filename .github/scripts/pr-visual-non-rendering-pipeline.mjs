// Shared-works schema, ingestion/cron jobs, claim verification records, webhook
// signing-secret plumbing, and the in-app What's New feed contract (JOV-16956).
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
import { WEBHOOK_SECRET_FILES } from './pr-visual-non-rendering-webhooks.mjs';

export const PIPELINE_BACKEND_FILES = [
  ...WEBHOOK_SECRET_FILES,
  // Shared works (JOV-16690): Drizzle tables, the pure access policy and the
  // server-side identity/grant store. Nothing renders them until the releases
  // table reads shared works (JOV-16691); the lib/works PGlite evals prove them.
  'apps/web/lib/db/schema/work-access.ts',
  'apps/web/lib/works/collaboration-policy.ts',
  'apps/web/lib/works/shared-works.server.ts',
  'apps/web/lib/works/work-identity.server.ts',
  'apps/web/app/api/cron/process-ingestion-jobs/route.ts',
  // Queue drain and its workflow worker: database rows and Sentry reports only.
  'apps/web/lib/cron/queue-tick.ts',
  'apps/web/lib/connectors/workflows/process-workflow-runs.ts',
  'apps/web/app/app/(shell)/dashboard/releases/actions.ts',
  'apps/web/app/onboarding/actions/connect-spotify.ts',
  // Remote-avatar import: a server action and its pure host policy, no markup.
  // The onboarding avatar UI has its own capture route.
  'apps/web/app/onboarding/actions/avatar.ts',
  'apps/web/lib/images/avatar-source-policy.ts',
  'apps/web/lib/claim/claim-verification.server.ts',
  // Pure claim/payment/proof records; their transition tests prove behavior.
  'apps/web/lib/claim/claim-verification.ts',
  'apps/web/lib/claim/reach-hold.ts',
  'apps/web/lib/claim/reach-recheck-queue.server.ts',
  'apps/web/lib/claim/reach-recheck.server.ts',
  // Claim locking and the verified-draft claim write: server data, no markup.
  // AgentClaimScreen renders what the page passes it; its tests cover states.
  'apps/web/lib/agent-acquisition/draft-claim.server.ts',
  'apps/web/lib/ingestion/jobs/open-retry-job.ts',
  'apps/web/lib/ingestion/jobs/spotify-import-retry.ts',
  'apps/web/lib/ingestion/processor.ts',
  'apps/web/lib/ingestion/scheduler.ts',
  'apps/web/lib/onboarding/spotify-import-retry.ts',
  'apps/web/lib/onboarding/claim-side-effects.ts',
  // JOV-16956: What's New feed contract + sidebar variant resolver emit no markup.
  'apps/web/lib/sidebar-whats-new-card.ts',
  'apps/web/lib/whats-new.ts',
  // Press-photo ingestion fetches and uploads bytes; it renders nothing. The
  // per-hop allowlist is proved by tests/unit/lib/dsp-enrichment and the
  // avatar http-client suite.
  'apps/web/lib/dsp-enrichment/jobs/press-photo-ingestion.ts',
  'apps/web/lib/ingestion/avatar/http-client.ts',
];
