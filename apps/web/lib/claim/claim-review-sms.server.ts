import 'server-only';
import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { sendOutboundSms } from '@/lib/notifications/providers/sms/outbound-sms';
import { logger } from '@/lib/utils/logger';

async function sendReviewSms(cardId: string, artist: string) {
  const to = env.CLAIM_REVIEW_SMS_TO?.trim();
  if (!to) return 'missing_destination';
  try {
    const link = new URL(APP_ROUTES.ADMIN_INBOX, BASE_URL);
    link.searchParams.set('case', `summer-card:${cardId}`);
    const result = await sendOutboundSms({
      to,
      body: `${artist}: a claim is waiting. ${link.href}`,
    });
    return result.success ? null : 'send_failed';
  } catch {
    return 'sender_exception';
  }
}

export async function notifyClaimReviewer(cardId: string, artist: string) {
  const reason = await sendReviewSms(cardId, artist);
  if (!reason) return;
  const message = 'Claim review SMS failed';
  logger.error(message, { cardId, reason });
  await captureError(message, new Error(reason), { cardId }).catch(() => {});
}
