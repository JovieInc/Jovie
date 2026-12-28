import { parseWindowToMs } from './config';
import type {
  RateLimitConfig,
  RateLimitReadResult,
  RateLimitResult,
} from './types';

/**
 * A mandatory limit on staging, counted in its Postgres (JOV-18213). Same
 * limit and window as production, on fixed windows, shared by every instance.
 * A failed count throws, and the caller refuses exactly as it does when
 * Upstash is down.
 *
 * The ledger is imported on use, so code that only builds a limiter does not
 * load the database client.
 */
const ledger = () => import('@/lib/preview-ledger.server');

function currentWindow(
  config: RateLimitConfig,
  identifier: string,
  at: number
) {
  const windowMs = parseWindowToMs(config.window);
  const start = Math.floor(at / windowMs) * windowMs;
  return {
    key: `limit:${config.prefix}:${identifier}:${start}`,
    reset: start + windowMs,
    ttlSeconds: Math.ceil(windowMs / 1000),
  };
}

export async function limitInPreviewLedger(
  config: RateLimitConfig,
  identifier: string,
  now = Date.now()
): Promise<RateLimitResult> {
  const { key, reset, ttlSeconds } = currentWindow(config, identifier, now);
  const { addWithin } = await ledger();
  const count = await addWithin(key, 1, config.limit, ttlSeconds);
  return {
    success: count !== null,
    limit: config.limit,
    remaining: count === null ? 0 : config.limit - count,
    reset: new Date(reset),
    reason: count === null ? `${config.name} rate limit exceeded` : undefined,
    backend: 'postgres',
  };
}

export async function refundInPreviewLedger(
  config: RateLimitConfig,
  identifier: string,
  charge: RateLimitResult
): Promise<void> {
  const chargedAt = charge.reset.getTime() - 1;
  const { giveBack } = await ledger();
  await giveBack(currentWindow(config, identifier, chargedAt).key, 1);
}

export async function readPreviewLedger(
  config: RateLimitConfig,
  identifier: string,
  now = Date.now()
): Promise<RateLimitReadResult> {
  const { key, reset } = currentWindow(config, identifier, now);
  const { readTotal } = await ledger();
  const used = await readTotal(key);
  return {
    available: true,
    backend: 'postgres',
    limit: config.limit,
    remaining: Math.max(0, config.limit - used),
    resetTime: used === 0 ? null : reset,
    observedAt: now,
  };
}
