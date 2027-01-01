/**
 * Long-lived retry jobs for work that waits on an outage (JOV-16140).
 *
 * A Spotify outage lasts hours, not seconds (a lapsed Premium plan returned
 * 403 for every call). Jobs built here throw `IngestionRetryLaterError` while
 * the outage lasts; the scheduler backs that off like a rate limit (up to 15
 * minutes), and the queue drains at least every 30 minutes, so 24 attempts
 * keep retrying for roughly 5 to 12 hours before the job fails for good,
 * which the scheduler reports as "Ingestion job permanently failed". The
 * drain's sweeps can re-queue terminal failures still inside the bounded
 * recovery window. Open jobs retain custody of their exact artist.
 */

import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  inArray,
  type SQL,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { ingestionJobs } from '@/lib/db/schema/ingestion';

const OPEN_RETRY_MAX_ATTEMPTS = 24;

/** How far back the drain's sweeps look for work still waiting. */
export const RETRY_SWEEP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** Subjects a sweep re-queues per queue drain. */
export const RETRY_SWEEP_BATCH = 25;

/** Thrown while an outage lasts, so the job backs off long and retries. */
export class IngestionRetryLaterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IngestionRetryLaterError';
  }
}

/**
 * Queue one retry job per subject: a pending or processing job for the same
 * subject already covers it and its id is returned instead. Throws on
 * database failure; callers in error paths catch.
 */
export async function enqueueOpenRetryJob(input: {
  readonly jobType: string;
  readonly subjectId: string;
  readonly payload: Record<string, unknown> & {
    readonly spotifyArtistId: string | null;
  };
}): Promise<string | null> {
  const identity = and(
    eq(ingestionJobs.jobType, input.jobType),
    drizzleSql`${ingestionJobs.payload}->>'creatorProfileId' = ${input.subjectId}`,
    drizzleSql`${ingestionJobs.payload}->>'spotifyArtistId' IS NOT DISTINCT FROM ${input.payload.spotifyArtistId}::text`
  );
  const [existing] = await db
    .select({ id: ingestionJobs.id })
    .from(ingestionJobs)
    .where(
      and(identity, inArray(ingestionJobs.status, ['pending', 'processing']))
    )
    .limit(1);
  if (existing) return existing.id;

  const [previous] = await db
    .select({ id: ingestionJobs.id, status: ingestionJobs.status })
    .from(ingestionJobs)
    .where(identity)
    .orderBy(desc(ingestionJobs.createdAt), desc(ingestionJobs.id))
    .limit(1);
  if (previous && ['pending', 'processing'].includes(previous.status))
    return previous.id;
  const { insertJobWithDedup } = await import('./insert');
  // The terminal predecessor is a stable generation. Concurrent requests
  // choose the same key and the existing unique index admits one successor.
  // Include the artist so an obsolete artist's job cannot swallow a new claim.
  const dedupKey = JSON.stringify([
    input.jobType,
    input.subjectId,
    input.payload.spotifyArtistId,
    previous?.id ?? 'initial',
  ]);
  return insertJobWithDedup({
    jobType: input.jobType,
    payload: { ...input.payload, dedupKey },
    dedupKey,
    status: 'pending',
    runAt: new Date(),
    priority: 1,
    attempts: 0,
    maxAttempts: OPEN_RETRY_MAX_ATTEMPTS,
  });
}

/**
 * A live job retains custody. A terminal failure must not block recovery
 * for the rest of the sweep's bounded age window. Match payload identity
 * so legacy keys are also recognized without swallowing a different artist.
 */
export function noOpenRetryJob(
  jobType: string,
  subjectIdColumn: SQL | { getSQL(): SQL },
  spotifyArtistIdColumn: SQL | { getSQL(): SQL }
): SQL {
  return drizzleSql`NOT EXISTS (
    SELECT 1 FROM ${ingestionJobs}
    WHERE ${ingestionJobs.jobType} = ${jobType}
      AND ${ingestionJobs.payload}->>'creatorProfileId' = ${subjectIdColumn}::text
      AND ${ingestionJobs.payload}->>'spotifyArtistId' IS NOT DISTINCT FROM ${spotifyArtistIdColumn}::text
      AND ${ingestionJobs.status} IN ('pending', 'processing')
  )`;
}
