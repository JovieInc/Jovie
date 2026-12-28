import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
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

export const POST = defineRoute(
  {
    route: '/api/stripe/checkout/client-failure',
    access: signedInAccess(),
    rateLimit: async ({ auth }) => {
      const rate = await navigationTelemetryLimiter.limit(
        `checkout-failure:${auth.userId}`
      );
      return rate.success ? null : new Response(null, { status: 429 });
    },
    body: { schema, maxBodySize: 512, redactParseErrors: true },
  },
  ({ auth: { userId }, body: { reason } }) => {
    captureRevenueSpineFailure({
      reportingOwner: 'checkout-route',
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
);
