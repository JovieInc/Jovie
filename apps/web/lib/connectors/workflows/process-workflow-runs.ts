/**
 * Claims due workflow_runs and executes them. Callers authenticate first:
 * the process-workflow-runs route and queue-tick both check CRON_SECRET.
 *
 * - CAS claim: UPDATE ... SET status='running' WHERE status='queued' AND runAt<=now()
 * - Process MAX_RUNS_PER_TICK runs, MAX_CONCURRENT_RUNS in parallel
 * - Unknown workflow kinds are failed immediately (fail-closed)
 */

import { and, eq, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { isMissingConnectorWorkflowTablesError } from '@/lib/connectors/schema-errors';
import { db } from '@/lib/db';
import { workflowRuns } from '@/lib/db/schema/connectors';
import { captureError, captureWarning } from '@/lib/error-tracking';
import {
  ONBOARDING_PRESENCE_BUILD_WORKFLOW_KIND,
  runOnboardingPresenceBuild,
} from '@/lib/onboarding/presence-build';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from '@/lib/release-to-revenue/types';
import { initializeReleaseToRevenueRun } from '@/lib/release-to-revenue/workflows/initialize-run';
import { logger } from '@/lib/utils/logger';
import { executePackagingSwapExperiment } from '@/lib/workflows/youtube-packaging/swap-executor';
import { PACKAGING_SWAP_EXPERIMENT_WORKFLOW_KIND } from '@/lib/workflows/youtube-packaging/types';
import {
  executeApprovedAction,
  markWorkflowFailed,
} from './execute-approved-action';

const MAX_RUNS_PER_TICK = 20;
const MAX_CONCURRENT_RUNS = 5;
/** Reclaim in-flight runs whose lease expired (lambda timeout / crash guard). */
const LEASE_DURATION_MS = 10 * 60 * 1000;

function leaseExpiredBefore(now: Date) {
  const staleBefore = new Date(now.getTime() - LEASE_DURATION_MS);
  return or(
    lt(workflowRuns.leaseExpiresAt, now),
    and(
      isNull(workflowRuns.leaseExpiresAt),
      lt(workflowRuns.updatedAt, staleBefore)
    )
  );
}

export async function processWorkflowRuns(): Promise<Response> {
  const now = new Date();

  try {
    const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);

    // Step 1: SELECT claimable runs — queued due now, or running with expired lease
    const claimableRuns = await db
      .select({ id: workflowRuns.id, kind: workflowRuns.kind })
      .from(workflowRuns)
      .where(
        or(
          and(eq(workflowRuns.status, 'queued'), lte(workflowRuns.runAt, now)),
          and(eq(workflowRuns.status, 'running'), leaseExpiredBefore(now))
        )
      )
      .limit(MAX_RUNS_PER_TICK);

    if (claimableRuns.length === 0) {
      return NextResponse.json({ ok: true, processed: 0 });
    }

    // Step 2: CAS claim by ID — atomically transition/refresh lease to 'running'
    const claimableIds = claimableRuns.map(r => r.id);
    const claimed = await db
      .update(workflowRuns)
      .set({
        status: 'running',
        claimedAt: now,
        leaseExpiresAt,
        updatedAt: now,
      })
      .where(
        and(
          inArray(workflowRuns.id, claimableIds),
          or(
            and(
              eq(workflowRuns.status, 'queued'),
              lte(workflowRuns.runAt, now)
            ),
            and(eq(workflowRuns.status, 'running'), leaseExpiredBefore(now))
          )
        )
      )
      .returning({
        id: workflowRuns.id,
        kind: workflowRuns.kind,
      });

    if (claimed.length === 0) {
      return NextResponse.json({ ok: true, processed: 0 });
    }

    logger.info('[process-workflow-runs] claimed runs', {
      count: claimed.length,
    });

    // Process in batches of MAX_CONCURRENT_RUNS
    let processed = 0;
    let failed = 0;

    for (let i = 0; i < claimed.length; i += MAX_CONCURRENT_RUNS) {
      const batch = claimed.slice(i, i + MAX_CONCURRENT_RUNS);
      await Promise.allSettled(
        batch.map(async run => {
          try {
            if (run.kind === 'execute_approved_action') {
              await executeApprovedAction({ workflowRunId: run.id });
              processed++;
            } else if (run.kind === RELEASE_TO_REVENUE_WORKFLOW_KIND) {
              await initializeReleaseToRevenueRun({ workflowRunId: run.id });
              processed++;
            } else if (run.kind === PACKAGING_SWAP_EXPERIMENT_WORKFLOW_KIND) {
              await executePackagingSwapExperiment({ workflowRunId: run.id });
              processed++;
            } else if (run.kind === ONBOARDING_PRESENCE_BUILD_WORKFLOW_KIND) {
              await runOnboardingPresenceBuild(run.id);
              processed++;
            } else {
              logger.warn('[process-workflow-runs] unknown workflow kind', {
                runId: run.id,
                kind: run.kind,
              });
              await markWorkflowFailed(
                run.id,
                `unknown workflow kind: ${run.kind}`
              );
              failed++;
            }
          } catch (err) {
            logger.error('[process-workflow-runs] run threw unexpectedly', {
              runId: run.id,
              kind: run.kind,
              err,
            });
            await captureError('process-workflow-runs run error', err, {
              runId: run.id,
              kind: run.kind,
            });
            await markWorkflowFailed(
              run.id,
              err instanceof Error ? err.message : String(err)
            );
            failed++;
          }
        })
      );
    }

    return NextResponse.json({
      ok: true,
      claimed: claimed.length,
      processed,
      failed,
    });
  } catch (err) {
    if (isMissingConnectorWorkflowTablesError(err)) {
      logger.info(
        '[process-workflow-runs] connector workflow tables not migrated; skipping tick'
      );
      return NextResponse.json({ ok: true, processed: 0, skipped: true });
    }

    // JOV-2326: a failed cron tick is self-healing — the next tick (6 min) will retry
    // any pending rows. Log at warn level to avoid Sentry noise from transient Neon
    // connection failures; escalate only if the error recurs persistently.
    logger.warn(
      '[process-workflow-runs] cron tick failed (transient, will retry)',
      {
        err,
      }
    );
    await captureWarning('process-workflow-runs cron tick failed', err, {});
    return NextResponse.json({ error: 'internal-error' }, { status: 500 });
  }
}
