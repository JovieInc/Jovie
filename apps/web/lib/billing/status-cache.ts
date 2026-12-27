import 'server-only';

import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';

/**
 * Shared billing-status cache key used by `/api/billing/status` writes and
 * webhook invalidation (`lib/stripe/webhooks/utils.ts`). Keep the prefix
 * identical so Tasks can reconcile a Pro grant when live entitlements
 * degrade to free on a transient billing read failure.
 */
export const BILLING_STATUS_CACHE_KEY_PREFIX = 'billing:status:v1:';

export function getBillingStatusCacheKey(userId: string): string {
  return `${BILLING_STATUS_CACHE_KEY_PREFIX}${userId}`;
}

export interface BillingStatusCachePayload {
  isPro: boolean;
  plan: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialNotificationsSent: number;
}

export interface BillingStatusCacheEntry {
  payload: BillingStatusCachePayload;
  cachedAt: string;
}

export async function readCachedBillingStatus(
  userId: string
): Promise<BillingStatusCacheEntry | null> {
  const redis = getRedis();
  if (!redis) return null;

  try {
    const cached = await redis.get<BillingStatusCacheEntry>(
      getBillingStatusCacheKey(userId)
    );
    if (!cached) return null;

    const entry =
      typeof cached === 'string'
        ? (JSON.parse(cached) as BillingStatusCacheEntry)
        : cached;

    if (!entry?.payload || typeof entry.payload.isPro !== 'boolean') {
      return null;
    }

    return entry;
  } catch (error) {
    void captureWarning('Billing status cache read failed', undefined, {
      operation: 'billing/status-cache',
    });

    logger.warn('Billing status cache read failed', {
      userId,
      error,
    });
    return null;
  }
}
