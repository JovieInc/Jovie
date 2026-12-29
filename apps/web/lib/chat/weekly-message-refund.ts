import {
  isGatewayInsufficientFundsError,
  isRetryableGatewayProviderError,
} from '@/lib/ai/gateway-errors';
import type { StreamErrorInfo } from '@/lib/chat/reply-started';
import { aiChatWeeklyPlanAwareLimiter } from '@/lib/rate-limit/limiters';
import type { RateLimitResult } from '@/lib/rate-limit/types';

/**
 * One turn's weekly message, given back when the AI refuses it before any
 * reply. The charge is taken before the AI call and returned at most once, and
 * only for a refusal our server saw, so a client cannot earn messages by
 * stopping, disconnecting or replaying. The hourly limit still counts the try.
 *
 * `charge` is the successful weekly charge, or null when the turn took none.
 */
export function createWeeklyMessageRefund(
  userId: string,
  plan: string | null,
  charge: RateLimitResult | null
) {
  let settled = false;
  return async (
    error: unknown,
    { replyStarted }: StreamErrorInfo
  ): Promise<void> => {
    if (settled) return;
    settled = true;
    if (!charge || replyStarted) return;
    if (
      isGatewayInsufficientFundsError(error) ||
      isRetryableGatewayProviderError(error)
    ) {
      await aiChatWeeklyPlanAwareLimiter.refund(userId, plan, charge);
    }
  };
}
