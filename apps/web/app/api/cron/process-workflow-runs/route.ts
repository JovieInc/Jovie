/**
 * Cron: /api/cron/process-workflow-runs (every 6 minutes)
 *
 * Decision hierarchy compliance (per .claude/rules/infra.md):
 * 1. Webhook/event: N/A — workflow runs are triggered by the approve endpoint
 *    which already inserts the row. We need a processor to execute them.
 * 2. Inline after-action: The approve endpoint inserts the run; execution
 *    happens here so the HTTP response is not delayed by the Google Calendar call.
 * 3. On-demand: Not applicable — the work must happen after approval.
 * 4. Existing cron: process-ingestion-jobs handles different workflow types;
 *    workflow_runs has different semantics (concurrent, multi-step).
 * 5. New cron: Required here because calendar API calls are external and slow.
 *
 * Cadence: 6 minutes (JOV-2500). The original every-minute cadence kept Neon's
 * production compute warm 24/7 (5-minute autosuspend never fired between ticks),
 * adding ~$10-25/month of compute overage at zero users. The 6-minute cadence
 * gives the compute a ~1-minute idle window to autosuspend between ticks. The
 * tradeoff is up to ~6 minutes between approval and execution; acceptable until
 * we move to event-driven enqueue (see JOV-2500 follow-on).
 *
 * The work lives in processWorkflowRuns. queue-tick calls that directly: Vercel
 * cron requests arrive on the deployment host, which this route's trusted-host
 * check refuses.
 *
 * Cost impact: 1 DB query/tick + up to 20 Google Calendar API calls/tick
 * at 240 ticks/day = max 4,800 Google API calls/day at full load.
 * In practice: only runs when there are queued workflow_runs rows.
 */

import { processWorkflowRuns } from '@/lib/connectors/workflows/process-workflow-runs';
import { verifyCronRequest } from '@/lib/cron/auth';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/process-workflow-runs',
    requireTrustedOrigin: true,
  });
  if (authError) return authError;

  return processWorkflowRuns();
}
