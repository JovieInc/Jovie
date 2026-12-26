import { z } from 'zod';
import { getCachedAuth } from '@/lib/auth/cached';
import { checkoutReasons } from '@/lib/billing/start-checkout';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import { navigationTelemetryLimiter } from '@/lib/rate-limit';

const schema = z
  .object({
    reason: z.enum(checkoutReasons),
    attemptId: z.string().uuid(),
    elapsedMs: z.number().int().nonnegative().safe(),
  })
  .strict();

export async function POST(request: Request) {
  const { userId } = await getCachedAuth({ session: 'fresh' });
  if (!userId) return new Response(null, { status: 401 });
  const rate = await navigationTelemetryLimiter.limit(
    `checkout-failure:${userId}`
  );
  if (!rate.success) return new Response(null, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { reason } = parsed.data;
  captureRevenueSpineFailure({
    stage: 'checkout',
    userId,
    failureCode: `client_${reason}`,
    severity:
      reason === 'recovered' || reason === 'slow_redirect'
        ? 'degraded'
        : 'blocked',
  });
  return new Response(null, { status: 204 });
}
