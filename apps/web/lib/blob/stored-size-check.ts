import 'server-only';

import { del } from '@vercel/blob';
import { getBlobCommandOptions } from '@/lib/blob-config';
import { env } from '@/lib/env-server';
import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';
import { redisStoreEnvFrom, selectRedisStore } from '@/lib/redis-store';
import { readStoredSize } from './stored-size';

/**
 * Checks the stored size of browser uploads.
 *
 * Issuing an upload URL records its pathname and limit here. The frequent job
 * then reads the size from storage and deletes anything over the limit, so the
 * limit holds whatever the browser reports or skips.
 */
const QUEUE_KEY = 'blob:stored-size-checks:v1';
/** An upload that starts just before its URL expires may finish after it. */
const EXPIRY_GRACE_MS = 15 * 60 * 1000;
const BATCH_SIZE = 200;
const CONCURRENCY = 10;

function getQueue() {
  if (selectRedisStore(redisStoreEnvFrom(env)).kind !== 'upstash') return null;
  const redis = getRedis();
  if (!redis) throw new Error('stored-size-check-queue-unavailable');
  return redis;
}

/** Throws when the check cannot be recorded, so no unchecked URL is issued. */
export async function scheduleStoredSizeCheck(input: {
  readonly pathname: string;
  readonly maximumSizeInBytes: number;
  readonly uploadExpiresAt: number;
}): Promise<void> {
  await getQueue()?.zadd(QUEUE_KEY, {
    score: input.uploadExpiresAt + EXPIRY_GRACE_MS,
    member: `${input.maximumSizeInBytes}:${input.pathname}`,
  });
}

/** `done` is true once the pathname needs no further checks. */
async function checkStoredSize(
  pathname: string,
  maximumSizeInBytes: number,
  uploadClosed: boolean
): Promise<{ done: boolean; removed: boolean }> {
  const stored = await readStoredSize(pathname);
  if (!stored) return { done: uploadClosed, removed: false };
  if (stored.size === null) throw new Error('stored-size-unconfirmed');
  if (stored.size <= maximumSizeInBytes) return { done: true, removed: false };
  await del(pathname, getBlobCommandOptions());
  await captureWarning('Removed an oversized upload', undefined, {
    maximumSizeInBytes,
  });
  // The URL can be used again until it expires, so keep checking until then.
  return { done: uploadClosed, removed: true };
}

export async function runStoredSizeChecks(
  now: Date = new Date()
): Promise<{ checked: number; removed: number }> {
  const queue = getQueue();
  if (!queue) return { checked: 0, removed: 0 };
  const entries = await queue.zrange<(string | number)[]>(
    QUEUE_KEY,
    0,
    BATCH_SIZE - 1,
    { withScores: true }
  );
  const checks: { member: string; closesAt: number }[] = [];
  for (let i = 0; i < entries.length; i += 2) {
    checks.push({
      member: String(entries[i]),
      closesAt: Number(entries[i + 1]),
    });
  }

  const finished: string[] = [];
  const failures: unknown[] = [];
  let removed = 0;
  for (let i = 0; i < checks.length; i += CONCURRENCY) {
    await Promise.all(
      checks.slice(i, i + CONCURRENCY).map(async ({ member, closesAt }) => {
        const separator = member.indexOf(':');
        try {
          const result = await checkStoredSize(
            member.slice(separator + 1),
            Number(member.slice(0, separator)),
            closesAt <= now.getTime()
          );
          if (result.done) finished.push(member);
          if (result.removed) removed += 1;
        } catch (error) {
          failures.push(error);
        }
      })
    );
  }
  if (finished.length > 0) await queue.zrem(QUEUE_KEY, ...finished);
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `${failures.length} stored size checks failed`
    );
  }
  return { checked: checks.length, removed };
}

export function storedSizeCheckCronJob<T>(
  run: (name: string, job: () => Promise<Record<string, unknown>>) => Promise<T>
): Promise<T> {
  return run('storedSizeChecks', () => runStoredSizeChecks());
}
