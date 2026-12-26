import { createRateLimiter } from './rate-limiter';

// Request an explicit "unavailable" decision in production so a Redis outage
// cannot turn into a denial from a per-instance fallback bucket.
const common = {
  algorithm: 'fixed-window',
  analytics: false,
  trafficClass: 'anonymous',
  requireRedis: true,
} as const;
const sessionSteps = createRateLimiter({
  ...common,
  name: 'Onboarding steps per session',
  prefix: 'onboarding_step_session',
  limit: 60,
  window: '10 m',
});
const addressSteps = createRateLimiter({
  ...common,
  name: 'Onboarding steps per IP',
  prefix: 'onboarding_step_ip',
  limit: 1000,
  window: '1 h',
});

export async function stepLimitReached(sessionId: string, ip: string) {
  // Refused replays must not consume the shared carrier's allowance.
  for (const [limiter, key] of [
    [sessionSteps, sessionId],
    [addressSteps, ip],
  ] as const) {
    const result = await limiter.limit(key);
    if (result.unavailable || result.degraded) return false;
    if (!result.success) return true;
  }
  return false;
}
