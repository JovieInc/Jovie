import 'server-only';
import { captureWarning } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';

const REDIS_KEY_PREFIX = 'admin:role:';

/**
 * Deletes a leftover `admin:role:*` key. `isAdmin` does not read Redis.
 * Grant and revoke still delete the key so an older instance during
 * rollout cannot keep a cached denial.
 */
export function invalidateAdminCache(userId: string): void {
  const redis = getRedis();
  if (!redis) return;

  const cacheKey = `${REDIS_KEY_PREFIX}${userId}`;
  redis.del(cacheKey).catch(error => {
    captureWarning('[admin/roles] Failed to invalidate Redis cache', error);
  });
}
