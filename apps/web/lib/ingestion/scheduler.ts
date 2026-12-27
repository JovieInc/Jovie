import { and, sql as drizzleSql, eq, gte, inArray, lte } from 'drizzle-orm';
import { type DbOrTransaction } from '@/lib/db';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { musicFetchEnrichmentPayloadSchema } from '@/lib/dsp-enrichment/jobs/musicfetch-enrichment';
import { sendClaimInvitePayloadSchema } from '@/lib/email/jobs/send-claim-invite';
import { captureError } from '@/lib/error-tracking';
import {
  isMusicfetchInvalidServicesError,
  isMusicfetchVendorUnavailable,
  MusicfetchBudgetExceededError,
  MusicfetchRequestError,
} from '@/lib/musicfetch/errors';
import { logger } from '@/lib/utils/logger';
import { IngestionRetryLaterError } from './jobs/open-retry-job';
import {
  beaconsPayloadSchema,
  instagramPayloadSchema,
  layloPayloadSchema,
  linktreePayloadSchema,
  tiktokPayloadSchema,
  twitterPayloadSchema,
  youtubePayloadSchema,
} from './jobs/schemas';
import type { JobFailureReason } from './jobs/types';
import { IngestionStatusManager } from './status-manager';
import { ExtractionError } from './strategies/base';

// Retry configuration
const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 5000; // 5 seconds
const MAX_BACKOFF_MS = 300000; // 5 minutes
const RATE_LIMIT_BASE_BACKOFF_MS = 30000; // 30 seconds
const RATE_LIMIT_MAX_BACKOFF_MS = 900000; // 15 minutes

const MAX_CONCURRENT_JOBS_PER_HOST = 2;
const CLAIM_CANDIDATE_MULTIPLIER = 3;
const STUCK_PROCESSING_AFTER_MS = 20 * 60 * 1000;

/**
 * Calculate exponential backoff delay with jitter.
 */
export function calculateBackoff(
  attempt: number,
  reason: JobFailureReason = 'transient'
): number {
  const base =
    reason === 'rate_limited' ? RATE_LIMIT_BASE_BACKOFF_MS : BASE_BACKOFF_MS;
  const cap =
    reason === 'rate_limited' ? RATE_LIMIT_MAX_BACKOFF_MS : MAX_BACKOFF_MS;
  const exponentialDelay = base * Math.pow(2, attempt - 1);
  const jitterRange = reason === 'rate_limited' ? 5000 : 1000;
  const jitter = Math.random() * jitterRange; // NOSONAR (S2245) - Non-security use: exponential backoff jitter to prevent thundering herd
  return Math.min(exponentialDelay + jitter, cap);
}

/**
 * Determine the failure reason from an error.
 */
export function determineJobFailure(error: unknown): {
  message: string;
  reason: JobFailureReason;
} {
  if (
    error instanceof ExtractionError &&
    error.code === 'SOCIAL_HTML_DISABLED'
  ) {
    return { message: error.message, reason: 'permanent' };
  }

  if (error instanceof ExtractionError && error.code === 'RATE_LIMITED') {
    return { message: error.message, reason: 'rate_limited' };
  }

  if (
    error instanceof MusicfetchBudgetExceededError ||
    (error instanceof MusicfetchRequestError && error.statusCode === 429)
  ) {
    return { message: error.message, reason: 'rate_limited' };
  }

  // An outage lasts hours: back retry-later jobs (onboarding Spotify import,
  // held claim reach) off like a rate limit, up to 15 minutes, so 24 attempts
  // span the outage.
  if (error instanceof IngestionRetryLaterError) {
    return { message: error.message, reason: 'rate_limited' };
  }

  if (isMusicfetchVendorUnavailable(error)) {
    return {
      message:
        error instanceof Error
          ? error.message
          : 'MusicFetch vendor unavailable',
      reason: 'permanent',
    };
  }

  if (
    error instanceof MusicfetchRequestError &&
    isMusicfetchInvalidServicesError(error)
  ) {
    return { message: error.message, reason: 'permanent' };
  }

  const message =
    error instanceof Error ? error.message : 'Unknown ingestion error';
  return { message, reason: 'transient' };
}

function getJobHost(job: typeof ingestionJobs.$inferSelect): string | null {
  const type = job.jobType ?? (job as { job_type?: string }).job_type;
  if (type === 'spotify_catalog_page') return 'provider:spotify';
  if (type === 'youtube_uploads_page') return 'provider:youtube';
  if (type === 'release_discovery') return 'provider:catalog';
  if (type === 'musicfetch_enrichment') return 'provider:musicfetch';

  const payloadUrl =
    typeof job.payload === 'object' && job.payload !== null
      ? (job.payload as Record<string, unknown>).sourceUrl
      : null;

  if (typeof payloadUrl !== 'string') return null;

  try {
    return new URL(payloadUrl).hostname.toLowerCase();
  } catch (error) {
    logger.debug('Failed to parse job host', {
      error:
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error),
      payloadUrl,
    });
    return null;
  }
}

/**
 * Get count of currently processing jobs per host.
 */
async function getProcessingHostCounts(
  tx: DbOrTransaction
): Promise<Map<string, number>> {
  const processingJobs = await tx
    .select({
      jobType: ingestionJobs.jobType,
      payload: ingestionJobs.payload,
    })
    .from(ingestionJobs)
    .where(eq(ingestionJobs.status, 'processing'));

  return processingJobs.reduce((map, job) => {
    const host =
      typeof job.payload === 'object' && job.payload !== null
        ? getJobHost(job as typeof ingestionJobs.$inferSelect)
        : null;

    if (!host) return map;
    map.set(host, (map.get(host) ?? 0) + 1);
    return map;
  }, new Map<string, number>());
}

const JOB_TYPE_TO_SCHEMA_MAP = {
  import_linktree: linktreePayloadSchema,
  import_laylo: layloPayloadSchema,
  import_youtube: youtubePayloadSchema,
  import_beacons: beaconsPayloadSchema,
  import_instagram: instagramPayloadSchema,
  import_tiktok: tiktokPayloadSchema,
  import_twitter: twitterPayloadSchema,
  send_claim_invite: sendClaimInvitePayloadSchema,
  musicfetch_enrichment: musicFetchEnrichmentPayloadSchema,
} as const;

/**
 * Extract creator profile ID from a job based on its type.
 */
export function getCreatorProfileIdFromJob(
  job: typeof ingestionJobs.$inferSelect
): string | null {
  const schema =
    JOB_TYPE_TO_SCHEMA_MAP[job.jobType as keyof typeof JOB_TYPE_TO_SCHEMA_MAP];
  if (!schema) return null;

  const parsed = schema.safeParse(job.payload);
  return parsed.success ? parsed.data.creatorProfileId : null;
}

function shouldRetryJob(
  job: Pick<typeof ingestionJobs.$inferSelect, 'attempts' | 'maxAttempts'>,
  reason: JobFailureReason
): boolean {
  const maxAttempts = job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  return reason !== 'permanent' && job.attempts < maxAttempts;
}

/**
 * Handle job failure with retry logic.
 */
export async function handleIngestionJobFailure(
  tx: DbOrTransaction,
  job: typeof ingestionJobs.$inferSelect,
  error: unknown
): Promise<void> {
  const { message, reason } = determineJobFailure(error);
  const maxAttempts = job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const shouldRetry = shouldRetryJob(job, reason);

  const creatorProfileId = getCreatorProfileIdFromJob(job);
  if (creatorProfileId) {
    if (shouldRetry) {
      await IngestionStatusManager.recordErrorForRetry(
        tx,
        creatorProfileId,
        message
      );
    } else {
      await IngestionStatusManager.markFailedAfterRetries(
        tx,
        creatorProfileId,
        message
      );
    }
  }

  if (!shouldRetry && !isMusicfetchVendorUnavailable(error)) {
    await captureError('Ingestion job permanently failed', error, {
      jobId: job.id,
      jobType: job.jobType,
      attempts: job.attempts,
      maxAttempts,
      reason,
    });
  }

  await failJob(tx, job, message, { reason });
}

/**
 * Claim pending jobs for processing.
 * Respects maxAttempts and only claims jobs that are ready to run.
 */
export async function claimPendingJobs(
  tx: DbOrTransaction,
  now: Date,
  limit = 5
): Promise<(typeof ingestionJobs.$inferSelect)[]> {
  const stuckBefore = new Date(now.getTime() - STUCK_PROCESSING_AFTER_MS);
  const stuckJobs = await tx
    .select({ jobType: ingestionJobs.jobType, payload: ingestionJobs.payload })
    .from(ingestionJobs)
    .where(
      and(
        eq(ingestionJobs.status, 'processing'),
        lte(ingestionJobs.updatedAt, stuckBefore)
      )
    )
    .limit(50);

  await tx
    .update(ingestionJobs)
    .set({
      status: 'pending',
      error: 'Processing timeout; requeued',
      runAt: now,
      nextRunAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(ingestionJobs.status, 'processing'),
        lte(ingestionJobs.updatedAt, stuckBefore)
      )
    );

  const stuckProfileIds = stuckJobs
    .map(stuckJob =>
      getCreatorProfileIdFromJob({
        jobType: stuckJob.jobType,
        payload: stuckJob.payload,
      } as typeof ingestionJobs.$inferSelect)
    )
    .filter((id): id is string => id !== null);

  await IngestionStatusManager.handleStuckJobs(
    tx,
    stuckProfileIds,
    stuckBefore,
    'Processing timeout; requeued'
  );

  const exhaustedJobs = await tx
    .select({
      id: ingestionJobs.id,
      maxAttempts: ingestionJobs.maxAttempts,
    })
    .from(ingestionJobs)
    .where(
      and(
        eq(ingestionJobs.status, 'pending'),
        lte(ingestionJobs.runAt, now),
        gte(ingestionJobs.attempts, ingestionJobs.maxAttempts)
      )
    )
    .limit(50);

  for (const job of exhaustedJobs) {
    await tx
      .update(ingestionJobs)
      .set({
        status: 'failed',
        error: `Exceeded max attempts (${job.maxAttempts})`,
        updatedAt: new Date(),
      })
      .where(eq(ingestionJobs.id, job.id));
  }

  const processingHostCounts = await getProcessingHostCounts(tx);

  const candidateLimit = Math.max(limit * CLAIM_CANDIDATE_MULTIPLIER, limit);
  const candidateResult = await tx.execute(
    drizzleSql`
      select *
      from ingestion_jobs
      where status = 'pending'
        and run_at <= ${now}
        and attempts < max_attempts
      order by priority asc, run_at asc
      limit ${candidateLimit}
      for update skip locked
    `
  );

  const candidates =
    candidateResult.rows as (typeof ingestionJobs.$inferSelect)[];

  const hostCounts = new Map(processingHostCounts);
  const selectedIds: string[] = [];

  for (const candidate of candidates) {
    const host = getJobHost(candidate);

    if (host) {
      const current = hostCounts.get(host) ?? 0;
      if (current >= MAX_CONCURRENT_JOBS_PER_HOST) {
        continue;
      }
      hostCounts.set(host, current + 1);
    }

    selectedIds.push(candidate.id);

    if (selectedIds.length >= limit) break;
  }

  if (selectedIds.length === 0) return [];

  return tx
    .update(ingestionJobs)
    .set({
      status: 'processing',
      attempts: drizzleSql`${ingestionJobs.attempts} + 1`,
      updatedAt: new Date(),
    })
    .where(inArray(ingestionJobs.id, selectedIds))
    .returning();
}

/**
 * Only the current lease holder may finish a job: the row must still be
 * processing under the claim this worker made. The claim increments
 * `attempts`, so it doubles as the fencing token: a worker whose job was
 * requeued as stuck (and maybe re-claimed) can no longer move it. Formal
 * model: scripts/formal/models/job-lease.tla.ts.
 */
function heldByClaim(
  job: Pick<typeof ingestionJobs.$inferSelect, 'id' | 'attempts'>
) {
  return and(
    eq(ingestionJobs.id, job.id),
    eq(ingestionJobs.status, 'processing'),
    eq(ingestionJobs.attempts, job.attempts)
  );
}

function warnIfLeaseLost(
  written: readonly unknown[],
  job: Pick<typeof ingestionJobs.$inferSelect, 'id' | 'attempts'>,
  outcome: string
) {
  if (written.length > 0) return;
  logger.warn('Ingestion job outcome dropped: lease no longer held', {
    jobId: job.id,
    attempt: job.attempts,
    outcome,
  });
}

/**
 * Mark a job as failed with optional retry scheduling.
 */
export async function failJob(
  tx: DbOrTransaction,
  job: typeof ingestionJobs.$inferSelect,
  error: string,
  options: { reason?: JobFailureReason } = {}
): Promise<void> {
  const maxAttempts = job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const reason = options.reason ?? 'transient';
  const shouldRetry = shouldRetryJob(job, reason);

  if (shouldRetry) {
    const backoffMs = calculateBackoff(job.attempts, reason);
    const nextRunAt = new Date(Date.now() + backoffMs);

    logger.info('Scheduling job retry', {
      jobId: job.id,
      attempt: job.attempts,
      maxAttempts,
      reason,
      nextRunAt,
      backoffMs,
    });

    const written = await tx
      .update(ingestionJobs)
      .set({
        status: 'pending',
        error,
        nextRunAt,
        runAt: nextRunAt,
        updatedAt: new Date(),
      })
      .where(heldByClaim(job))
      .returning({ id: ingestionJobs.id });
    warnIfLeaseLost(written, job, 'retry');
  } else {
    logger.warn('Job failed permanently', {
      jobId: job.id,
      attempts: job.attempts,
      maxAttempts,
      error,
    });

    const written = await tx
      .update(ingestionJobs)
      .set({
        status: 'failed',
        error,
        updatedAt: new Date(),
      })
      .where(heldByClaim(job))
      .returning({ id: ingestionJobs.id });
    warnIfLeaseLost(written, job, 'failed');
  }
}

/**
 * Mark a job as succeeded.
 */
export async function succeedJob(
  tx: DbOrTransaction,
  job: typeof ingestionJobs.$inferSelect
): Promise<void> {
  const written = await tx
    .update(ingestionJobs)
    .set({
      status: 'succeeded',
      error: null,
      updatedAt: new Date(),
    })
    .where(heldByClaim(job))
    .returning({ id: ingestionJobs.id });
  warnIfLeaseLost(written, job, 'succeeded');
}

/**
 * Reset a failed job for retry (admin action).
 */
export async function resetJobForRetry(
  tx: DbOrTransaction,
  jobId: string
): Promise<boolean> {
  const [updated] = await tx
    .update(ingestionJobs)
    .set({
      status: 'pending',
      error: null,
      attempts: 0,
      runAt: new Date(),
      nextRunAt: null,
      updatedAt: new Date(),
    })
    .where(eq(ingestionJobs.id, jobId))
    .returning({ id: ingestionJobs.id });

  return !!updated;
}
