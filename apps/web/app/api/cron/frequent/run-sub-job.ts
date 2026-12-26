import { CanaryReceiptFreshnessError } from '@/lib/canaries/receipt-freshness';
import { captureError } from '@/lib/error-tracking';
import { RedisOperabilityError } from '@/lib/redis-operability';
import { logger } from '@/lib/utils/logger';

export interface SubJobResult {
  success: boolean;
  skipped?: boolean;
  error?: string;
  data?: Record<string, unknown>;
}

export async function runSubJob(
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
