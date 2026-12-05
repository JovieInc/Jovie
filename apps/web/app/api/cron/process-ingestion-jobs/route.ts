/**
 * Cron handler for processing ingestion jobs.
 *
 * Runs every 6 minutes to claim and process pending ingestion jobs (e.g. MusicFetch enrichment).
 * Mirrors the logic in /api/ingestion/jobs but triggered by Vercel Cron instead of manual POST.
 *
 * Schedule: every 6 minutes (configured in vercel.json). The 6-minute cadence
 * lets Neon's 5-minute autosuspend reclaim the production compute between
 * ticks instead of keeping it warm 24/7 (JOV-2500). Latency cost: up to
 * ~6 minutes between enqueue and processing — acceptable for background
 * enrichment. If a workflow needs faster turnaround, prefer event-driven
 * enqueue over reducing this cadence.
 */

import { NextResponse } from 'next/server';
import { requeueHeldClaimReach } from '@/lib/claim/reach-recheck.server';
import { verifyCronRequest } from '@/lib/cron/auth';
import { db, withRetry } from '@/lib/db';
import { captureError } from '@/lib/error-tracking';
import {
  claimPendingJobs,
  handleIngestionJobFailure,
  processJob,
  SELF_MANAGED_JOB_TYPES,
  succeedJob,
} from '@/lib/ingestion/processor';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { requeueFailedSpotifyImports } from '@/lib/onboarding/spotify-import-retry';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 300;

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;
const MAX_CONCURRENT_JOBS = 3;

export async function GET(request: Request) {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/process-ingestion-jobs',
  });
  if (authError) return authError;

  const now = new Date();
  let processed = 0;
  let attempted = 0;
  const errors: string[] = [];

  // Never throws: queues retries for failed onboarding Spotify imports so
  // this drain can claim them below.
  await requeueFailedSpotifyImports(now);
  await requeueHeldClaimReach(now);

  try {
    const claimed = await withRetry(
      () => withSystemIngestionSession(tx => claimPendingJobs(tx, now, 5)),
      'ingestion.claimPendingJobs'
    );

    attempted = claimed.length;

    const processJobTransaction = async (
      job: (typeof claimed)[number]
    ): Promise<boolean> => {
      try {
        // Self-managed processors (social imports) own their own short
        // DB-only transaction phases and must NOT be wrapped: holding BEGIN
        // across their external fetches leaves the Postgres session
        // idle-in-transaction until Neon terminates it (JOV-10139).
        // DSP/email processors keep the ingestion-session transaction for
        // RLS identity and multi-statement atomicity.
        if (SELF_MANAGED_JOB_TYPES.has(job.jobType)) {
          await processJob(db, job);
        } else {
          await withSystemIngestionSession(tx => processJob(tx, job));
        }
        await withSystemIngestionSession(tx => succeedJob(tx, job));
        return true;
      } catch (error) {
        // Failure bookkeeping runs on its own healthy connection — never
        // inside the session that observed the failure.
        await withSystemIngestionSession(tx =>
          handleIngestionJobFailure(tx, job, error)
        );

        const msg = error instanceof Error ? error.message : String(error);
        logger.error('Ingestion job failed', {
          jobId: job.id,
          error:
            error instanceof Error
              ? { message: error.message, stack: error.stack }
              : String(error),
        });

        await captureError('Ingestion job failed', error, {
          route: '/api/cron/process-ingestion-jobs',
          jobId: job.id,
          jobType: job.jobType,
          attempts: job.attempts,
        });

        errors.push(`Job ${job.id}: ${msg}`);
        return false;
      }
    };

    for (let i = 0; i < claimed.length; i += MAX_CONCURRENT_JOBS) {
      const batch = claimed.slice(i, i + MAX_CONCURRENT_JOBS);
      const results = await Promise.all(batch.map(processJobTransaction));
      processed += results.filter(Boolean).length;
    }

    return NextResponse.json(
      { ok: true, attempted, processed, errors },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error('Ingestion cron runner error', {
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error),
    });
    await captureError('Ingestion cron processing failed', error, {
      route: '/api/cron/process-ingestion-jobs',
      method: 'GET',
    });
    return NextResponse.json(
      { error: 'Failed to process ingestion jobs' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
