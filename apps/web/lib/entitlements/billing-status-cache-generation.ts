import 'server-only';

import {
  type BillingStatusCacheEntry,
  type BillingStatusCachePayload,
  getBillingStatusCacheKey,
  readCachedBillingStatus,
} from '@/lib/billing/status-cache';
import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';

/**
 * Generation fence for the billing-status Redis cache.
 *
 * `/api/billing/status` reads the billing row and then writes the snapshot to
 * Redis without awaiting it. A Stripe webhook can commit and invalidate in
 * between, and the late SET then put the old snapshot back for an hour; Tasks
 * and the status route trust that snapshot during a billing-read outage.
 *
 * Each invalidation bumps a per-user generation counter. A writer reads the
 * generation BEFORE it reads the billing row and tags the snapshot with it; a
 * reader serves a snapshot only while its tag equals the current generation.
 * A snapshot read before a committed billing write is therefore never served
 * after that write's invalidation. No clocks are compared.
 * Modelled in scripts/formal/models/entitlement-cache.tla.ts.
 */
export const BILLING_STATUS_CACHE_GENERATION_KEY_PREFIX =
  'billing:status:generation:v1:';

/** Outlives every snapshot written under an older generation (1 h TTL). */
const GENERATION_TTL_SECONDS = 3 * 60 * 60;

export interface GenerationTaggedBillingStatusEntry
  extends BillingStatusCacheEntry {
  generation: number;
}

export function getBillingStatusCacheGenerationKey(userId: string): string {
  return `${BILLING_STATUS_CACHE_GENERATION_KEY_PREFIX}${userId}`;
}

function toGeneration(value: unknown): number | null {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** Current generation; null when Redis is unavailable (then never cache). */
export async function readBillingStatusCacheGeneration(
  userId: string
): Promise<number | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return toGeneration(
      await redis.get(getBillingStatusCacheGenerationKey(userId))
    );
  } catch (error) {
    void captureWarning(
      'Billing status cache generation read failed',
      undefined,
      { operation: 'entitlements/billing-status-cache-generation' }
    );

    logger.warn('Billing status cache generation read failed', {
      userId,
      error,
    });
    return null;
  }
}

/** Called after every committed billing write (webhook invalidation). */
export async function bumpBillingStatusCacheGeneration(
  userId: string
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  const key = getBillingStatusCacheGenerationKey(userId);
  await redis.incr(key);
  await redis.expire(key, GENERATION_TTL_SECONDS);
}

/**
 * Fire-and-forget write of a snapshot read under `generation`. Skipped when
 * the generation could not be read, so an untagged snapshot is never stored.
 */
export function writeGenerationTaggedBillingStatus(
  userId: string,
  payload: BillingStatusCachePayload,
  generation: number | null,
  ttlSeconds: number
): void {
  const redis = getRedis();
  if (!redis || generation === null) return;
  const entry: GenerationTaggedBillingStatusEntry = {
    payload,
    cachedAt: new Date().toISOString(),
    generation,
  };
  redis
    .set(getBillingStatusCacheKey(userId), JSON.stringify(entry), {
      ex: ttlSeconds,
    })
    .catch(error => {
      void captureWarning('Billing status cache write failed', undefined, {
        operation: 'entitlements/billing-status-cache-generation',
      });

      logger.warn('Billing status cache write failed', { userId, error });
    });
}

/**
 * The cached snapshot, only if no billing write was invalidated after it was
 * read. Untagged (pre-fence) entries are ignored.
 */
export async function readCurrentCachedBillingStatus(
  userId: string
): Promise<GenerationTaggedBillingStatusEntry | null> {
  // Entry first, then the generation: a stale entry can only exist after its
  // bump, so a generation read after the entry read always exposes it. Read in
  // parallel (or the other way round) a bump could land between the two.
  const entry = await readCachedBillingStatus(userId);
  if (!entry) return null;
  const generation = await readBillingStatusCacheGeneration(userId);
  if (generation === null) return null;
  const tagged = entry as Partial<GenerationTaggedBillingStatusEntry>;
  if (tagged.generation !== generation) return null;
  return entry as GenerationTaggedBillingStatusEntry;
}
