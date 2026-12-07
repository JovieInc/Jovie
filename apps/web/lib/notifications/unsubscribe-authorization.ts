import { trackUnsubscribeError } from '@/lib/notifications/analytics';
import { verifySubscriptionManagementToken } from '@/lib/notifications/management-token';
import {
  buildErrorResponse,
  buildMissingIdentifierResponse,
  buildValidationErrorResponse,
  type NotificationDomainResponse,
} from '@/lib/notifications/response';
import {
  normalizeSubscriptionEmail,
  normalizeSubscriptionPhone,
} from '@/lib/notifications/validation';
import type {
  NotificationChannel,
  NotificationUnsubscribeResponse,
} from '@/types/notifications';

export async function authorizeUnsubscribeRequest(
  email: string | undefined,
  phone: string | undefined,
  managementToken: string | undefined,
  artist_id: string,
  method: string | undefined,
  channel: NotificationChannel | undefined
): Promise<
  | {
      normalizedEmail: string;
      normalizedPhone: null;
      targetChannel: 'email';
    }
  | NotificationDomainResponse<NotificationUnsubscribeResponse>
> {
  if (!email && !phone) {
    const targetChannel = channel || (phone ? 'sms' : 'email');
    await trackUnsubscribeError({
      artist_id,
      error_type: 'missing_identifier',
      method,
      channel: targetChannel,
    });
    return buildMissingIdentifierResponse(
      'Either email or phone must be provided'
    );
  }

  const normalizedEmail = normalizeSubscriptionEmail(email) ?? null;
  const normalizedPhone = normalizeSubscriptionPhone(phone) ?? null;

  if (phone && !normalizedPhone) {
    const targetChannel = channel || 'sms';
    await trackUnsubscribeError({
      artist_id,
      error_type: 'validation_error',
      validation_errors: ['Invalid phone number'],
      channel: targetChannel,
    });
    return buildValidationErrorResponse('Please provide a valid phone number');
  }

  const targetChannel: NotificationChannel =
    channel || (normalizedEmail ? 'email' : 'sms');

  if (!normalizedEmail && !normalizedPhone) {
    await trackUnsubscribeError({
      artist_id,
      error_type: 'missing_identifier',
      method,
      channel: targetChannel,
    });
    return buildMissingIdentifierResponse('Contact required to unsubscribe');
  }

  if (targetChannel === 'email') {
    if (!normalizedEmail) {
      await trackUnsubscribeError({
        artist_id,
        error_type: 'validation_error',
        validation_errors: ['Email is required for the email channel'],
        method,
        channel: targetChannel,
      });
      return buildValidationErrorResponse(
        'Email is required to unsubscribe from email notifications'
      );
    }

    if (
      !verifySubscriptionManagementToken(
        managementToken,
        artist_id,
        normalizedEmail
      )
    ) {
      await trackUnsubscribeError({
        artist_id,
        error_type: 'authorization_error',
        method,
        channel: targetChannel,
      });
      return buildErrorResponse(
        403,
        'Verify your email to manage notifications',
        'forbidden'
      );
    }

    return {
      normalizedEmail,
      normalizedPhone: null,
      targetChannel,
    };
  }

  if (!normalizedPhone) {
    await trackUnsubscribeError({
      artist_id,
      error_type: 'validation_error',
      validation_errors: ['Phone is required for the SMS channel'],
      method,
      channel: targetChannel,
    });
    return buildValidationErrorResponse(
      'Phone is required to unsubscribe from text notifications'
    );
  }

  // Browser-supplied phone knowledge is not proof of control. The verified
  // provider webhook remains the authoritative path for STOP requests.
  await trackUnsubscribeError({
    artist_id,
    error_type: 'authorization_error',
    method,
    channel: targetChannel,
  });
  return buildErrorResponse(
    403,
    'Reply STOP to unsubscribe from text notifications',
    'forbidden'
  );
}
