import type { StreamEmailRequest } from './policy';

const NON_FAN_MAIL = new Set([
  'broadcast:changelog',
  'broadcast:weekly-recap',
  'cold:claim-invite',
  'founder:internal-preview',
  'lifecycle:internal-preview',
  'founder:customer-voice-reply',
  'founder:verification-decision',
  'inbox:inbox-routing-reply',
  'lifecycle:confirm',
  'lifecycle:checkout',
  'lifecycle:share',
  'lifecycle:fan',
  'lifecycle:week',
  'founder:founder-live',
  'founder:founder-code',
  'founder:founder-checkout',
  'founder:founder-paid',
  'lifecycle:founder-welcome',
  'lifecycle:signup-recovery',
  'transactional:auth-otp',
  'transactional:changelog-subscribe-verify',
  'transactional:content-universe-today',
  'transactional:customer-voice-reply',
  'transactional:dsp-bio-update',
  'transactional:founder-alert',
  'transactional:dunning-payment-failed',
  'transactional:dunning-payment-recovered',
  'transactional:failed',
  'transactional:ended',
  'transactional:cancelled',
  'transactional:subscription_refund',
  'transactional:yearly',
  'transactional:public',
  'transactional:public-unchecked',
  'transactional:more',
  'transactional:turned-down',
  'transactional:subscription-receipt',
  'transactional:promo-download-delivery',
  'transactional:promo-download-otp',
  'transactional:tip-thank-you',
  'transactional:waitlist-invite',
  'transactional:waitlist-joined',
  'transactional:waitlist-welcome',
  'transactional:welcome',
  'transactional:winback-capability-shipped',
  'transactional:xperi-allmusic-submission',
]);

export type CheckFanConsent = (
  artistId: string,
  email: string
) => Promise<boolean>;

export async function canDeliverToFan(
  request: StreamEmailRequest,
  check: CheckFanConsent | undefined
): Promise<boolean> {
  const { fanArtistId, stream, purpose, to } = request;
  if (!fanArtistId && NON_FAN_MAIL.has(`${stream}:${purpose}`)) return true;
  if (request.cc?.length) return false;
  if (
    !fanArtistId &&
    stream === 'transactional' &&
    purpose === 'fan-subscription-verify' &&
    request.consent.basis === 'auth-request'
  )
    return true;
  if (!fanArtistId || !check) return false;
  try {
    return (await check(fanArtistId, to.trim().toLowerCase())) === true;
  } catch {
    throw new Error('Unable to verify fan email consent');
  }
}
