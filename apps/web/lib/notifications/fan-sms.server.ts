import 'server-only';
import { env } from '@/lib/env-server';
import { canStartFanSms } from './capture-validation';
import {
  isOutboundSmsConfigured,
  isOutboundSmsEnabled,
} from './providers/sms/outbound-sms';

const WEB_FORM_JOIN_VERIFIED = false;

export function isFanSmsAvailable(
  creatorIsPro: boolean,
  country?: string | null
) {
  return canStartFanSms(
    creatorIsPro,
    WEB_FORM_JOIN_VERIFIED &&
      (env.NATIVE_SMS_ENABLED === 'true' || env.NATIVE_SMS_ENABLED === '1') &&
      isOutboundSmsEnabled() &&
      isOutboundSmsConfigured(),
    country
  );
}
