/**
 * Consolidated Daily Maintenance Cron Handler
 *
 * Runs once daily at midnight UTC. Handles all daily/weekly housekeeping
 * in a single function with one cold start and one DB connection.
 *
 * Sub-jobs:
 * - Cleanup orphaned photos: every day
 * - Cleanup expired idempotency keys: every day
 * - Billing reconciliation: every day (safety net for webhooks)
 * - Trial analytics: persist trial events after billing reconciliation
 * - LogYourBody MRR source read: every day (RevenueCat provider receipt)
 * - Cleanup SMS subscribe intents: every day (folded from standalone cron per JOV-1901)
 * - Purge raw pixel IPs older than 48h: every day
 * - Waitlist auto-accept: every day when enabled
 * - Onboarding script self-improvement: every day (JOV-3806)
 * - Data retention: Sundays only (heavy operation)
 * - Under-enriched discography sweep: every day (bounded batch)
 * - AI crawler analytics sync: every day (Cloudflare GraphQL, GH-12748)
 * - Release outcome reconciliation: every day (bounded 30-day snapshots)
 * - Founder-review upload lease cleanup: every day (private Blob orphans)
 * - Teleprompter upload intent cleanup: every day (private Blob orphans)
 * - AI Gateway spend: every day (admin Costs row + >$5/day alert)
 * - Legacy claim sweep: every day when CLAIM_LEGACY_PROOF_SWEEP is on
 * - CRM network metric: every day on production (count-only, read-only)
 *
 * Each sub-job runs in an independent try-catch so one failure
 * doesn't block the others.
 *
 * Schedule: 0 0 * * * (configured in vercel.json)
 */

import { NextResponse } from 'next/server';
import { purgeExpiredAgentDrafts } from '@/lib/agent-acquisition/draft-purge.server';
import { recordDailyGatewaySpend } from '@/lib/ai/gateway-spend';
import {
  purgeOldPixelIps,
  runDataRetentionCleanup,
} from '@/lib/analytics/data-retention';
import { reconcileTrialAnalytics } from '@/lib/billing/trial-analytics.server';
import { runLegacyClaimVerificationSweep } from '@/lib/claim/legacy-verification.server';
import { verifyCronRequest } from '@/lib/cron/auth';
import { sweepAppleMusicCatalogCompletenessForCron } from '@/lib/discography/apple-music-import';
import { sweepUnderEnrichedProfilesForCron } from '@/lib/discography/re-enrich';
import { sweepLegacySlugsForCron } from '@/lib/discography/slug-migration';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { cleanupFounderReviewUploadLeases } from '@/lib/founder-review/server';
import { emitCrmNetworkMetric } from '@/lib/metrics/crm-network.server';
import {
  checkAlbumCoverage,
  FALSE_LINK_ALARM_FINGERPRINT,
  readShadowParitySummary,
} from '@/lib/music-resolver/resolve-parity.server';
import { runMusicResolverParityCorpus } from '@/lib/music-resolver/shadow';
import { runOnboardingScriptAggregation } from '@/lib/onboarding/script-aggregation';
import { getLybDailyMrr } from '@/lib/ovie/lyb-mrr.server';
import { runProfileSearchMonitoring } from '@/lib/profile-search/runner';
import { runDesignPartnerAutopilotSubJob } from '@/lib/release-to-revenue/autostart';
import { reconcileReleaseWorkflowRunOutcomes } from '@/lib/release-to-revenue/outcome-reconciliation';
import { cleanupExpiredTeleprompterUploadIntents } from '@/lib/teleprompter/takes/upload-intents';
import { logger } from '@/lib/utils/logger';
import {
  assertWaitlistAdmissionHealthy,
  reconcileWaitlistAdmission,
} from '@/lib/waitlist/admission-detector';
import { runWaitlistAutoAccept } from '@/lib/waitlist/auto-accept';
import { runReconciliation } from '../billing-reconciliation/route';
import { cleanupExpiredKeys } from '../cleanup-idempotency-keys/route';
import { cleanupOrphanedPhotos } from '../cleanup-photos/route';
import { cleanupSmsIntents } from '../cleanup-sms-intents/route';
import { syncAiCrawlerAnalyticsCron } from '../sync-ai-crawler-analytics/route';

export const runtime = 'nodejs';
export const maxDuration = 300; // 5 minutes for all sub-jobs

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

interface SubJobResult {
  success: boolean;
  skipped?: boolean;
  error?: string;
  data?: Record<string, unknown>;
}

async function runSubJob(
  name: string,
  fn: () => Promise<unknown>
): Promise<SubJobResult> {
  try {
    const data = await fn();
    return { success: true, data: data as Record<string, unknown> };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`[daily-maintenance] ${name} failed:`, error);
    await captureError(`Daily maintenance: ${name} failed`, error, {
      route: '/api/cron/daily-maintenance',
      subjob: name,
    });
    return { success: false, error: msg };
  }
}

export async function GET(request: Request) {
  const startTime = Date.now();

  const authError = verifyCronRequest(request, {
    route: '/api/cron/daily-maintenance',
  });
  if (authError) return authError;

  const results: Record<string, SubJobResult> = {};

  // 1. Cleanup orphaned photos
  results.cleanupPhotos = await runSubJob(
    'cleanupPhotos',
    cleanupOrphanedPhotos
  );

  // 2. Cleanup expired idempotency keys
  results.cleanupKeys = await runSubJob('cleanupKeys', async () => ({
    deleted: await cleanupExpiredKeys(),
  }));

  // 3. Billing reconciliation (daily safety net for webhooks)
  results.billingReconciliation = await runSubJob(
    'billingReconciliation',
    async () => {
      const r = await runReconciliation();
      return {
        success: r.success,
        stats: r.stats,
        duration: r.duration,
        errors: r.errors.length,
      };
    }
  );

  const billing = results.billingReconciliation;
  results.trialAnalytics =
    billing.success && billing.data?.success === true
      ? await runSubJob('trialAnalytics', reconcileTrialAnalytics)
      : {
          success: true,
          skipped: true,
          data: { reason: 'billing_reconciliation_unverified' },
        };

  // A missing binding leaves the feed disabled; an activated feed fails visibly
  // when its provider measurement is unavailable, stale, or unreconciled.
  results.lybDailyMrr = env.REVENUECAT_LYB_SECRET_API_KEY?.trim()
    ? await runSubJob('lybDailyMrr', async () => {
        const record = await getLybDailyMrr();
        if (record.state !== 'fresh') {
          throw new Error(`LogYourBody MRR source ${record.state}`);
        }
        return record;
      })
    : {
        success: true,
        skipped: true,
        data: { state: 'unavailable', mrrCents: null },
      };

  // 4. Cleanup SMS subscribe intents (folded from standalone cron per JOV-1901)
  results.cleanupSmsIntents = await runSubJob(
    'cleanupSmsIntents',
    cleanupSmsIntents
  );

  // 4b. Raw visitor IPs leave pixel events after 48 hours
  results.purgePixelIps = await runSubJob('purgePixelIps', purgeOldPixelIps);

  // 5. Waitlist auto-accept — no-op unless enabled by admin settings
  results.waitlistAutoAccept = await runSubJob(
    'waitlistAutoAccept',
    runWaitlistAutoAccept
  );

  // 5b. Admission detector: every pending user has a waitlist entry and no
  //     external customer waits past the review SLA (JOV-7701).
  results.waitlistAdmission = await runSubJob('waitlistAdmission', async () =>
    assertWaitlistAdmissionHealthy(await reconcileWaitlistAdmission())
  );

  // 6. Profile search monitoring — bounded to a 90-second sub-budget.
  results.profileSearchMonitoring = await runSubJob(
    'profileSearchMonitoring',
    () =>
      runProfileSearchMonitoring(
        Math.min(startTime + 90_000, Date.now() + 90_000)
      )
  );

  // 7. Under-enriched discography sweep — bounded daily batch (JOV-3068)
  results.discographyReEnrich = await runSubJob(
    'discographyReEnrich',
    sweepUnderEnrichedProfilesForCron
  );

  // 7b. Apple Music catalog completeness — add releases that exist only on
  //     Apple Music, weekly per profile, bounded batch (JOV-7140)
  results.appleMusicCatalogImport = await runSubJob(
    'appleMusicCatalogImport',
    sweepAppleMusicCatalogCompletenessForCron
  );

  // 8. Onboarding script self-improvement — recompute conversion counters,
  //    mine lint-clean LLM candidates, promote/retire variants (JOV-3806)
  results.onboardingScriptAggregation = await runSubJob(
    'onboardingScriptAggregation',
    runOnboardingScriptAggregation
  );

  // 9. AI crawler analytics sync — Cloudflare edge analytics (GH-12748)
  results.aiCrawlerAnalytics = await runSubJob(
    'aiCrawlerAnalytics',
    syncAiCrawlerAnalyticsCron
  );

  // 10. Release outcome reconciliation — bounded daily snapshots until mature.
  results.releaseOutcomeReconciliation = await runSubJob(
    'releaseOutcomeReconciliation',
    async () => {
      const summary = await reconcileReleaseWorkflowRunOutcomes();
      if (summary.failed > 0) {
        throw new Error(
          `${summary.failed} release outcome reconciliation${summary.failed === 1 ? '' : 's'} failed`
        );
      }
      return summary;
    }
  );

  // 10b. Design-partner autopilot — start a drafts-only release cycle when
  //      none ran in the last window (JOV-7140 dogfood proof).
  results.designPartnerAutopilot = await runSubJob(
    'designPartnerAutopilot',
    () => runDesignPartnerAutopilotSubJob()
  );

  // 11. Expired founder-review audio uploads that never bound to a receipt.
  results.founderReviewUploadLeases = await runSubJob(
    'founderReviewUploadLeases',
    async () => {
      const summary = await cleanupFounderReviewUploadLeases();
      if (summary.failed > 0) {
        throw new Error(
          `${summary.failed} founder-review upload lease${summary.failed === 1 ? '' : 's'} quarantined for manual cleanup`
        );
      }
      return summary;
    }
  );

  // 11b. Expired teleprompter uploads that never reached a saved sidecar.
  results.teleprompterUploadIntents = await runSubJob(
    'teleprompterUploadIntents',
    async () => {
      const summary = await cleanupExpiredTeleprompterUploadIntents();
      if (summary.failed > 0) {
        throw new Error(
          `${summary.failed} teleprompter upload intent cleanup${summary.failed === 1 ? '' : 's'} failed`
        );
      }
      return summary;
    }
  );

  // 12. AI Gateway spend by feature tag and model (summer-config#107 parity).
  results.aiGatewaySpend = await runSubJob('aiGatewaySpend', async () => {
    const spend = await recordDailyGatewaySpend();
    return {
      day: spend.day,
      totalUsd: spend.totalUsd,
      observed30dUsd: spend.observed30dUsd,
      cacheShare: spend.cacheShare,
      topTags: spend.byTag.slice(0, 5),
      alerts: spend.alerts,
    };
  });

  // Shadow-only resolver parity: durable cache, no product reads. The parity
  // reference is built from official DSP APIs (Spotify/Apple Music/Deezer ISRC
  // lookups); no third-party vendor is used as a benchmark oracle (JOV-7369).
  // The summary also folds in sampled organic resolves (resolve-parity) and
  // re-raises the false-link alarm while any candidate false link stands.
  results.musicResolverParity = await runSubJob(
    'musicResolverParity',
    async () => {
      const missing = await checkAlbumCoverage();
      if (missing)
        await captureError(
          'Multi-track release has only Spotify',
          new Error('remediation:discography-one-service'),
          { fingerprint: 'remediation:discography-one-service', missing }
        );
      await runMusicResolverParityCorpus();
      const summary = await readShadowParitySummary();
      if (summary.falseLinkAlarm.firing) {
        await captureError(
          'Music resolver false link',
          new Error(FALSE_LINK_ALARM_FINGERPRINT),
          {
            fingerprint: FALSE_LINK_ALARM_FINGERPRINT,
            candidateFalseLinks: summary.falseLinkAlarm.candidateFalseLinks,
          }
        );
      }
      return {
        receipts: summary.receipts,
        organicReceipts: summary.organicReceipts,
        falseLinkAlarm: summary.falseLinkAlarm,
        families: summary.families,
      };
    }
  );

  // 12a. Legacy `-2`/`-3` release and track URLs -> plain-language slugs,
  //      old URLs 308ing (slug policy follow-up to #23143), bounded batch.
  results.legacySlugMigration = await runSubJob(
    'legacySlugMigration',
    sweepLegacySlugsForCron
  );

  // 12b. Expired agent connector drafts (privacy policy retention, #23772).
  results.agentDraftPurge = await runSubJob(
    'agentDraftPurge',
    purgeExpiredAgentDrafts
  );

  // 12c. Grandfathered claims: 30-day nudge stage, then proof for 50k+
  //     (claim-verify spec Q2). Reports skipped while the code flag is off.
  results.legacyClaimSweep = await runSubJob('legacyClaimSweep', () =>
    runLegacyClaimVerificationSweep()
  );

  // 12d. CRM baseline: aggregate totals only, READ ONLY, production only
  //     (JOV-17531). Preview and local share a non-production database.
  results.crmNetworkMetric = await runSubJob('crmNetworkMetric', () =>
    emitCrmNetworkMetric()
  );

  results.youtubeRetention = await runSubJob('youtubeRetention', () =>
    runDataRetentionCleanup({ youtubeOnly: true })
  );

  // 13. Data retention — Sundays only (heavy operation)
  const isSunday = new Date().getDay() === 0;
  results.dataRetention = isSunday
    ? await runSubJob('dataRetention', runDataRetentionCleanup)
    : { success: true, skipped: true };

  const duration = Date.now() - startTime;
  const allSuccessful = Object.values(results).every(r => r.success);

  logger.info(`[daily-maintenance] Completed in ${duration}ms`, results);

  return NextResponse.json(
    {
      success: allSuccessful,
      results,
      duration,
    },
    {
      status: results.youtubeRetention.success
        ? allSuccessful
          ? 200
          : 207
        : 500,
      headers: NO_STORE_HEADERS,
    }
  );
}
