import 'server-only';

import { env } from '@/lib/env-server';
import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';

/**
 * Admission throttle (JOV-3379, Tim 2026-09-29): new cohorts open only while
 * the current cohort's open learnings (Linear issues labeled
 * `cohort-learning`) stay below the cap, so existing feedback is resolved
 * before more people arrive.
 */
export const COHORT_LEARNING_LABEL = 'cohort-learning';
export const MAX_OPEN_COHORT_LEARNINGS = 10;

/** How long the last successful count may stand in while Linear is unreadable. */
export const LEARNINGS_FALLBACK_MAX_AGE_MS = 24 * 60 * 60 * 1_000;
/** A claim can read the count twice and gives up at 20 seconds. */
const LINEAR_TIMEOUT_MS = 4_000;
const LAST_COUNT_KEY = 'waitlist:cohort-learnings:last-count:v1';
const OUTAGE_ALERT_KEY = 'waitlist:cohort-learnings:outage-alert:v1';
const OUTAGE_ALERT_SECONDS = 7 * 24 * 60 * 60;

interface SavedCount {
  readonly count: number;
  readonly readAt: number;
}

const QUERY = `query OpenCohortLearnings($label: String!, $first: Int!) {
  issues(
    first: $first
    filter: {
      labels: { name: { eq: $label } }
      state: { type: { nin: ["completed", "canceled"] } }
    }
  ) { nodes { id } }
}`;

async function readCountFromLinear(): Promise<number | null> {
  const apiKey = env.LINEAR_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: QUERY,
        variables: {
          label: COHORT_LEARNING_LABEL,
          first: MAX_OPEN_COHORT_LEARNINGS,
        },
      }),
      signal: AbortSignal.timeout(LINEAR_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Linear API error (${response.status})`);
    const payload = (await response.json()) as {
      data?: { issues?: { nodes?: unknown[] } };
      errors?: unknown[];
    };
    const nodes = payload.data?.issues?.nodes;
    if (payload.errors?.length || !Array.isArray(nodes)) {
      throw new Error('Linear GraphQL returned no issues');
    }
    return nodes.length;
  } catch (error) {
    void captureWarning(
      '[waitlist] Could not read open cohort learnings',
      undefined,
      { operation: 'waitlist/cohort-learnings' }
    );

    logger.warn('[waitlist] Could not read open cohort learnings', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return null;
  }
}

async function saveCount(count: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    const saved: SavedCount = { count, readAt: Date.now() };
    await Promise.all([
      redis.set(LAST_COUNT_KEY, saved, {
        ex: LEARNINGS_FALLBACK_MAX_AGE_MS / 1_000,
      }),
      redis.del(OUTAGE_ALERT_KEY),
    ]);
  } catch (error) {
    void captureWarning(
      '[waitlist] Could not save the cohort learnings count',
      undefined,
      { operation: 'waitlist/cohort-learnings' }
    );

    logger.warn('[waitlist] Could not save the cohort learnings count', error);
  }
}

/** One alert per outage: the next successful read clears the marker. */
async function alertOutageOnce(saved: SavedCount): Promise<void> {
  const first = await getRedis()
    ?.set(OUTAGE_ALERT_KEY, 1, { ex: OUTAGE_ALERT_SECONDS, nx: true })
    .catch(() => 'OK');
  if (first !== 'OK') return;
  await captureWarning(
    'Cohort learnings unreadable: admission is using the last saved count',
    new Error('Linear cohort-learning count is unreadable'),
    {
      fingerprint: 'cohort-learnings-unreadable',
      route: 'lib/waitlist/cohort-learnings',
      savedCount: saved.count,
      savedAt: new Date(saved.readAt).toISOString(),
    }
  );
}

async function readSavedCount(): Promise<number | null> {
  const saved = await getRedis()
    ?.get<SavedCount>(LAST_COUNT_KEY)
    .catch(() => null);
  if (
    !saved ||
    !Number.isInteger(saved.count) ||
    !(Date.now() - saved.readAt < LEARNINGS_FALLBACK_MAX_AGE_MS)
  ) {
    return null;
  }
  await alertOutageOnce(saved);
  return saved.count;
}

/**
 * Open cohort-learning count, capped at MAX_OPEN_COHORT_LEARNINGS. While
 * Linear cannot be read, the last successful count stands in for up to 24
 * hours. Null after that; callers must fail closed (admit nobody).
 */
export async function countOpenCohortLearnings(): Promise<number | null> {
  const count = await readCountFromLinear();
  if (count === null) return readSavedCount();
  await saveCount(count);
  return count;
}
