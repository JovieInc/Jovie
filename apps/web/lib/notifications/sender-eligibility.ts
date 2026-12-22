/**
 * Sender gates for creator-attributed email: reputation before the send, and
 * the atomic quota reservation right before the provider call.
 */

import { reserveEmailQuota } from '@/lib/notifications/quota';
import { checkReputation } from '@/lib/notifications/reputation';
import { logger } from '@/lib/utils/logger';
import type { SenderContext } from '@/types/notifications';

/**
 * Check sender reputation before sending. The quota is reserved separately,
 * atomically, right before the provider call (reserveSenderQuota).
 */
export async function checkSenderEligibility(
  senderContext: SenderContext
): Promise<{ eligible: boolean; reason?: string }> {
  const { creatorProfileId } = senderContext;

  const reputationCheck = await checkReputation(creatorProfileId);
  if (!reputationCheck.canSend) {
    logger.warn('[notifications] Send blocked by reputation', {
      creatorProfileId,
      status: reputationCheck.status,
      reason: reputationCheck.reason,
    });
    return {
      eligible: false,
      reason: reputationCheck.reason ?? 'Sending blocked due to reputation',
    };
  }

  return { eligible: true };
}

/**
 * Reserve one send against the creator's daily/monthly quota. The conditional
 * reservation is the gate, so concurrent sends cannot pass the cap (formal
 * model scripts/formal/models/fan-notification-send.tla.ts, quota cases).
 */
export async function reserveSenderQuota(
  senderContext: SenderContext
): Promise<{ eligible: boolean; reason?: string }> {
  const { creatorProfileId } = senderContext;
  const quota = await reserveEmailQuota(creatorProfileId);
  if (quota.allowed) return { eligible: true };
  logger.info('[notifications] Send blocked by quota', {
    creatorProfileId,
    reason: quota.reason,
    remaining: quota.remaining,
  });
  return {
    eligible: false,
    reason:
      quota.reason === 'daily_limit'
        ? 'Daily email limit reached'
        : 'Monthly email limit reached',
  };
}
