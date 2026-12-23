/**
 * Consolidated Frequent Cron Handler
 *
 * Runs every 30 minutes. Orchestrates sub-jobs that need sub-hourly frequency.
 * One cold start + one DB connection serves all jobs.
 *
 * Representative sub-jobs (docs/CRON_REGISTRY.md is the complete registry):
 * - DB warm ping (keeps Neon awake) and campaigns: every invocation
 * - Pixel forwarding retry: every other invocation (hourly)
 * - Schedule + send release notifications: every invocation
 * - Redis write/read operability canary: hourly
 * - Daily acquisition-canary receipt freshness alarm: hourly
 * - Summer company-state reconciliation: every invocation
 * - Proof stats (public counts) refresh + freshness withdrawal: hourly
 * - Agent test-account cleanup (expired leases only): 01, 07, 13, 19 UTC
 * - Customer-voice handoff retry: one Summer call only when 45s remain
 *
 * Each sub-job has its own try-catch, so one failure never blocks the rest.
 */

import { asc, sql as drizzleSql, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { testAccountCleanupCronJob } from '@/lib/accounts/test-account-cleanup-run.server';
import { describeAcquisitionBlock } from '@/lib/acquisition/eligibility';
import { getAcquisitionEligibility } from '@/lib/acquisition/eligibility.server';
import {
  getAuthSignupOnboardingCanaryStatus,
  getPublicProfileCanaryStatus,
} from '@/lib/admin/ops-queries';
import { runBillingSyncRemediation } from '@/lib/billing/sync-remediation';
import { storedSizeCheckCronJob } from '@/lib/blob/stored-size-check';
import {
  assertCanaryReceiptsFresh,
  CanaryReceiptFreshnessError,
} from '@/lib/canaries/receipt-freshness';
import {
  getReleaseEmailCanaryStatus,
  runReleaseEmailCanary,
} from '@/lib/canaries/release-email.server';
import { reconcileOrphanedAcceptedActions } from '@/lib/connectors/workflows/reconcile-orphaned-approved-actions';
import { verifyCronRequest } from '@/lib/cron/auth';
import { getOutreachBatchSize } from '@/lib/cron/outreach-batch-size';
import { customerVoiceHandoffRetryCronJob } from '@/lib/customer-voice/handoff-retry.server';
import { db, withRetry } from '@/lib/db';
import {
  discoveryKeywords,
  leadPipelineSettings,
  leads,
} from '@/lib/db/schema/leads';
import { processCampaigns } from '@/lib/email/campaigns/processor';
import { captureError } from '@/lib/error-tracking';
import { founderWelcomeJob } from '@/lib/founder-welcome/server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  claimPendingJobs,
  handleIngestionJobFailure,
  processJob,
  SELF_MANAGED_JOB_TYPES,
  succeedJob,
} from '@/lib/ingestion/processor';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { runAutoApprove } from '@/lib/leads/auto-approve';
import { resetBudgetIfNeeded, runDiscovery } from '@/lib/leads/discovery';
import { isInstantlyOutboundEnabled } from '@/lib/leads/outbound-gates';
import { processOutreachBatch } from '@/lib/leads/outreach-batch';
import { pipelineWarn } from '@/lib/leads/pipeline-logger';
import { processLeadBatch } from '@/lib/leads/process-batch';
import { cleanupExpiredSuppressions } from '@/lib/notifications/suppression';
import { companyHistoryCronJob } from '@/lib/ovie/company-history/configured.server';
import { refreshCompanyStateCache } from '@/lib/ovie/company-state.server';
import { fleetRoomCronJob } from '@/lib/ovie/fleet-room.server';
import { linearIssueSnapshotCronJob } from '@/lib/ovie/linear-issue-snapshot.server';
import { settleSummerCards } from '@/lib/ovie/summer-card-filing.server';
import { reconcileOrdinaryRunPublications } from '@/lib/profile/ordinary-run-withdrawal.server';
import { proofStatsCronJob } from '@/lib/proof-stats/cron.server';
import { shippedFixDeployStampCronJob } from '@/lib/recovery/shipped-fix-stamp-cron.server';
import {
  probeRedisOperability,
  RedisOperabilityError,
} from '@/lib/redis-operability';
import { warmAlphabetCache } from '@/lib/spotify/alphabet-cache';
import { processPendingEvents } from '@/lib/tracking/forwarding';
import { logger } from '@/lib/utils/logger';
import { runScheduledRefreshes } from '@/lib/youtube-library';
import { scheduleReleaseNotifications } from '../schedule-release-notifications/route';
import { sendPendingNotifications } from '../send-release-notifications/route';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface SubJobResult {
  success: boolean;
  skipped?: boolean;
  error?: string;
  data?: Record<string, unknown>;
}

async function runSubJob(
  name: string,
  fn: () => Promise<Record<string, unknown>>
): Promise<SubJobResult> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`[frequent-cron] ${name} failed:`, error);
    await captureError(`Frequent cron: ${name} failed`, error, {
      route: '/api/cron/frequent',
      subjob: name,
      fingerprint:
        error instanceof CanaryReceiptFreshnessError
          ? 'scheduled-acquisition-canary-stale'
          : undefined,
      error_class:
        error instanceof RedisOperabilityError
          ? `redis_operability_${error.kind}`
          : error instanceof CanaryReceiptFreshnessError
            ? 'canary_receipt_stale'
            : undefined,
    });
    return { success: false, error: msg };
  }
}

export async function GET(request: Request) {
  const startTime = Date.now();

  const authError = verifyCronRequest(request, {
    route: '/api/cron/frequent',
  });
  if (authError) return authError;

  const minute = new Date().getMinutes();
  const results: Record<string, SubJobResult> = {};

  // 1. DB warm ping — keeps Neon compute from auto-suspending
  results.dbWarmPing = await runSubJob('dbWarmPing', async () => {
    const pingStart = Date.now();
    await db.execute(drizzleSql`SELECT 1`);
    return { latencyMs: Date.now() - pingStart };
  });

  // 15-minute detector. Database only; it does not call /api/billing/health.
  results.billingSyncRemediation = await runSubJob(
    'billingSyncRemediation',
    async () => {
      const remediation = await runBillingSyncRemediation();
      return { ...remediation };
    }
  );

  // 1.5 Redis write/read canary — hourly. PING can remain green after a hard
  // command quota is exhausted, so only a real ephemeral write/read proves the
  // auth-routing store is usable. GETDEL consumes the canary and DEL provides
  // idempotent cleanup. Cost: 3 commands/run, <=2,232/month.
  results.redisOperability =
    minute < 15
      ? await runSubJob('redisOperability', async () => ({
          ...(await probeRedisOperability()),
        }))
      : { success: true, skipped: true };

  // JOV-7895: reuse the hourly detector slot; two Redis reads, no new cron.
  // Missing, stale or unreadable reports fail loud through the existing Sentry
  // error path even when acquisition/outreach is disabled.
  // JOV-9779: hourly release-email canary. Evaluates the canary release it
  // triggered last hour, then triggers the next one; steps 4-5 below schedule
  // and send it in this same invocation. One synthetic release and at most one
  // email to the synthetic canary inbox per hour; nothing when unconfigured.
  results.releaseEmailCanary =
    minute < 15
      ? await runSubJob('releaseEmailCanary', async () => {
          const receipt = await runReleaseEmailCanary(new Date());
          return { ...receipt } as unknown as Record<string, unknown>;
        })
      : { success: true, skipped: true };

  results.canaryReceiptFreshness =
    minute < 15
      ? await runSubJob('canaryReceiptFreshness', async () => {
          const [auth, profile, releaseEmail] = await Promise.all([
            getAuthSignupOnboardingCanaryStatus(),
            getPublicProfileCanaryStatus(),
            getReleaseEmailCanaryStatus(),
          ]);
          return assertCanaryReceiptsFresh(
            {
              'auth-signup-onboarding': auth,
              'public-profile': profile,
              'release-email': releaseEmail,
            },
            new Date()
          );
        })
      : { success: true, skipped: true };
  results.proofStats = await proofStatsCronJob(minute, runSubJob);
  results.shippedFixDeployStamp = await shippedFixDeployStampCronJob(runSubJob);
  results.storedSizeChecks = await storedSizeCheckCronJob(runSubJob);
  // JOV-7880: product truth every run; shipping and Linear hourly. Reads use the snapshot.
  results.companyState = await runSubJob('companyState', async () => {
    const snapshot = await refreshCompanyStateCache(new Date(), undefined, {
      includeExecution: minute < 15,
    });
    return {
      revision: snapshot.revision,
      activeConstraint: snapshot.activeConstraint,
      investigations: snapshot.investigations.length,
    };
  });
  // Hourly Ovie backstops: company history and the fleet room (webhook-first).
  results.companyHistory = await companyHistoryCronJob(minute, runSubJob);
  results.fleetRoom = await fleetRoomCronJob(minute, runSubJob);
  results.ordinaryRunWithdrawal = await runSubJob(
    'ordinaryRunWithdrawal',
    reconcileOrdinaryRunPublications
  );
  results.testAccountCleanup = await testAccountCleanupCronJob(
    new Date(),
    runSubJob
  );
  results.linearIssueSnapshot = await runSubJob(
    'linearIssues',
    linearIssueSnapshotCronJob
  ); // webhook backstop

  // Default-plus-deadline contract: an overdue founder ask records its
  // declared default (approve or reject) so nothing waits on Tim forever.
  // One indexed KV read per run; at most 100 compare-and-set writes.
  results.summerCardDefaults = await runSubJob(
    'summerCardDefaults',
    async () => ({ ...(await settleSummerCards(new Date())) })
  );
  // Welcome cards per admitted visitor; sends only the ones Tim approved.
  results.founderWelcome = await runSubJob('founderWelcome', founderWelcomeJob);

  // 2. Process campaigns — every invocation (15 min)
  results.campaigns = await runSubJob('campaigns', async () => {
    const campaignResult = await processCampaigns();
    const suppressionsCleared = await cleanupExpiredSuppressions();
    return { ...campaignResult, suppressionsCleared };
  });

  // 3. Pixel forwarding retry — every other invocation (~30 min)
  results.pixelRetry =
    minute >= 30
      ? await runSubJob('pixelRetry', async () => {
          const pixelResult = await processPendingEvents();
          return pixelResult as unknown as Record<string, unknown>;
        })
      : { success: true, skipped: true };

  // 4. Schedule release notifications — every invocation (15 min)
  results.scheduleNotifications = await runSubJob(
    'scheduleNotifications',
    async () => {
      const scheduleResult = await scheduleReleaseNotifications();
      return scheduleResult as unknown as Record<string, unknown>;
    }
  );

  // 5. Send release notifications — every invocation (15 min)
  results.sendNotifications = await runSubJob('sendNotifications', async () => {
    const notifResult = await sendPendingNotifications();
    return notifResult as unknown as Record<string, unknown>;
  });

  // 6. Lead discovery + qualification + auto-approve — every invocation (15 min)
  results.leadDiscovery = await runSubJob('leadDiscovery', async () => {
    // Fetch settings (upsert default if missing).
    // COST GATE (JOV-1901, JOV-12539): `enabled` defaults to false.
    // Discovery spends at most `daily_query_budget` SerpAPI searches a day
    // (10 per run). At SEARCH_QUERY_COST_USD.serpapi ($0.015), the approved
    // sample budget of 100 is at most $1.50/day. Auto-ingest stays off.
    // A larger budget goes back to Tim. Outreach still sends nothing:
    // Instantly is default-off and audience delivery is hard-denied.
    let [settings] = await db
      .select()
      .from(leadPipelineSettings)
      .where(eq(leadPipelineSettings.id, 1))
      .limit(1);

    if (!settings) {
      [settings] = await db
        .insert(leadPipelineSettings)
        .values({ id: 1 })
        .returning();
    }

    if (!settings?.enabled) {
      return { skipped: true, reason: 'pipeline_disabled' };
    }

    // Discovery (SerpAPI spend) stays behind its own `discoveryEnabled` flag.
    let discoveryResult: Awaited<ReturnType<typeof runDiscovery>> | null = null;
    if (settings.discoveryEnabled) {
      // Reset daily query budget if past reset time (or never initialized)
      settings = await resetBudgetIfNeeded(settings);

      const keywords = await db.select().from(discoveryKeywords);
      discoveryResult = await runDiscovery(settings, keywords, 'scheduled');

      // Health warning: zero results across all queries
      if (
        discoveryResult.queriesAnswered > 0 &&
        discoveryResult.newLeadsFound === 0 &&
        discoveryResult.candidatesProcessed === 0
      ) {
        pipelineWarn(
          'discovery',
          'Zero results across all queries — check SerpAPI key and quota',
          {
            queriesUsed: discoveryResult.queriesUsed,
            budgetRemaining: discoveryResult.budgetRemaining,
          }
        );
      }
    }

    // Qualify any unqualified leads on every tick, whatever their source.
    // Leads added by URL (POST /api/admin/leads) or left `discovered` after a
    // failed scrape must not wait for discovery to find something new.
    let qualificationResult = null;
    const unqualifiedLeads = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.status, 'discovered'))
      .orderBy(asc(leads.updatedAt))
      .limit(30);
    if (unqualifiedLeads.length > 0) {
      qualificationResult = await processLeadBatch(
        unqualifiedLeads.map(l => l.id)
      );

      // Health warning: high qualification error rate
      if (
        qualificationResult.total > 0 &&
        qualificationResult.error > qualificationResult.total * 0.5
      ) {
        pipelineWarn('qualify', 'High error rate in qualification batch', {
          errorRate: qualificationResult.error / qualificationResult.total,
          errors: qualificationResult.error,
          total: qualificationResult.total,
        });
      }
    }

    // Auto-approve qualified leads if enabled
    const autoApproveResult = await runAutoApprove(settings);

    return {
      discovery: discoveryResult ?? {
        skipped: true,
        reason: 'discovery_disabled',
      },
      qualification: qualificationResult,
      autoApprove: autoApproveResult,
    } as unknown as Record<string, unknown>;
  });

  // 6.5 Outreach — send a batch of pending emails after auto-approve
  results.outreach = await runSubJob('outreach', async () => {
    const [settings] = await db
      .select()
      .from(leadPipelineSettings)
      .where(eq(leadPipelineSettings.id, 1))
      .limit(1);

    if (settings?.enabled === false) {
      return { skipped: true, reason: 'pipeline_disabled' };
    }

    const batchSize = getOutreachBatchSize(startTime);
    if (batchSize === 0) {
      return { skipped: true, reason: 'insufficient_budget' };
    }

    // JOV-7696: autonomous cold outreach is deliberate acquisition, so it
    // waits for ACQUISITION_ELIGIBLE. Probe only when sends are switched on.
    if (isInstantlyOutboundEnabled()) {
      const eligibility = await getAcquisitionEligibility();
      if (!eligibility.eligible) {
        return {
          skipped: true,
          reason: 'acquisition_not_eligible',
          verdict: eligibility.verdict,
          firstBlocker: eligibility.firstBlocker?.id ?? null,
          detail: describeAcquisitionBlock(eligibility),
        };
      }
    }

    const outreachResult = await processOutreachBatch(batchSize);
    return outreachResult as unknown as Record<string, unknown>;
  });

  // 7. Warm Spotify alphabet cache — every 6 hours
  const hour = new Date().getHours();
  if (hour % 6 === 0 && minute < 15) {
    try {
      const warmResult = await warmAlphabetCache();
      results.alphabetCache = {
        success: true,
        data: warmResult as unknown as Record<string, unknown>,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      logger.error('[frequent-cron] Alphabet cache warming failed:', error);
      await captureError(
        'Frequent cron: alphabet cache warming failed',
        error,
        {
          route: '/api/cron/frequent',
          subjob: 'alphabetCache',
        }
      );
      results.alphabetCache = { success: false, error: msg };
    }
  } else {
    results.alphabetCache = { success: true, skipped: true };
  }

  // 8. Recover accepted suggested_actions missing workflow_runs enqueue
  results.workflowApprovalRecovery = await runSubJob(
    'workflowApprovalRecovery',
    async () => reconcileOrphanedAcceptedActions(20)
  );

  // 8.5 YouTube library refresh — JOV-5136. Real provider wiring lands with
  //     JOV-3189 (YouTube OAuth connector); with provider: null this is a
  //     no-op until channels exist.
  results.youtubeLibraryRefresh = await runSubJob(
    'youtubeLibraryRefresh',
    async () => {
      const refreshResult = await runScheduledRefreshes({ provider: null });
      return refreshResult as unknown as Record<string, unknown>;
    }
  );

  // JOV-17913: one saved customer-voice handoff per run. The runner skips the
  // Summer call unless this shared 60s job can still afford a 45s request.
  const handoffBudgetMs = 60_000;
  results.customerVoiceHandoff = await runSubJob(
    'customerVoiceHandoff',
    async () => ({
      ...(await customerVoiceHandoffRetryCronJob({
        now: new Date(),
        remainingMs: Math.max(0, handoffBudgetMs - (Date.now() - startTime)),
      })),
    })
  );

  // 9. Fallback ingestion job processing — drains up to 2 jobs if the
  //    dedicated cron hasn't picked them up. Runs last to stay within budget.
  const elapsed = Date.now() - startTime;
  if (elapsed < 50_000) {
    results.ingestionFallback = await runSubJob(
      'ingestionFallback',
      async () => {
        const fallbackNow = new Date();
        const claimed = await withRetry(
          () =>
            withSystemIngestionSession(tx =>
              claimPendingJobs(tx, fallbackNow, 2)
            ),
          'ingestion.claimPendingJobs'
        );
        let processed = 0;
        for (const job of claimed) {
          try {
            // Self-managed social processors own their short DB-only
            // phases and must not run inside a spanning transaction
            // (JOV-10139); DSP/email processors keep the ingestion-session
            // transaction for RLS identity and atomicity.
            if (SELF_MANAGED_JOB_TYPES.has(job.jobType)) {
              await processJob(db, job);
            } else {
              await withSystemIngestionSession(tx => processJob(tx, job));
            }
            await withSystemIngestionSession(tx => succeedJob(tx, job));
            processed++;
          } catch (error) {
            await withSystemIngestionSession(tx =>
              handleIngestionJobFailure(tx, job, error)
            );
            logger.error('[frequent-cron] ingestion fallback job failed', {
              jobId: job.id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
        return { claimed: claimed.length, processed };
      }
    );
  } else {
    results.ingestionFallback = { success: true, skipped: true };
  }

  const duration = Date.now() - startTime;
  const allSuccessful = Object.values(results).every(r => r.success);

  logger.info(`[frequent-cron] Completed in ${duration}ms`, results);

  return NextResponse.json(
    {
      success: allSuccessful,
      results,
      duration,
    },
    {
      status: allSuccessful ? 200 : 207,
      headers: NO_STORE_HEADERS,
    }
  );
}
