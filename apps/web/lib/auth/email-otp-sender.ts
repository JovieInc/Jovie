import { writeServerLog } from '@/lib/utils/server-log';
import 'server-only';

import { isInboxProofRecipient } from '@/lib/accounts/inbox-recipient';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { isSyntheticCanaryRecipient } from '@/lib/utils/email';
import { isDeterministicTestOtpEmail } from './rate-limit-rules';

/**
 * Better Auth `emailOTP.sendVerificationOTP` hook body.
 *
 * Every attempt writes one `[auth] email OTP send` line with an outcome
 * (`sent`, `skipped_test_email`, `failed`) so production logs can answer
 * "did the server receive and send it?" without guessing.
 *
 * `sendEmail` reports provider failures and skips as `{ success: false }`
 * instead of throwing. Treating that as success let Better Auth answer 200
 * and the form advance to the code step with no email in flight. A
 * non-success result now throws, so the client shows its send-failure copy.
 */
export interface EmailOtpSendInput {
  readonly email: string;
  readonly type: string;
  readonly otp: string;
}

type EmailOtpSendOutcome = 'sent' | 'skipped_test_email' | 'failed';

function logOutcome(
  outcome: EmailOtpSendOutcome,
  input: EmailOtpSendInput
): void {
  writeServerLog('info', '[auth] email OTP send', {
    outcome,
    type: input.type,
  });
}

export async function sendEmailOtp(input: EmailOtpSendInput): Promise<void> {
  if (
    isDeterministicTestOtpEmail(input.email) ||
    isSyntheticCanaryRecipient(input.email)
  ) {
    // Deterministic E2E path (specs type 424242) and prod-cert canaries (they
    // read the code from the verification table): nothing is sent, so canaries
    // never burn the transactional quota or bounce against jov.ie.
    logOutcome('skipped_test_email', input);
    return;
  }

  const requestedAt = Date.now();
  // The controlled receiving subdomain must exercise real sending but
  // cannot close an incident for real recipients.
  const tracker =
    !isInboxProofRecipient(input.email.toLowerCase()) &&
    env.VERCEL_ENV === 'production' &&
    env.AUTH_OTP_DELIVERY_ENABLED === 'true'
      ? await import('./otp-delivery.server')
      : null;
  const otpRequestId = await tracker?.beginOtpDelivery(
    requestedAt,
    input.type === 'sign-in' ? input.email : undefined
  );
  try {
    // Lazy import keeps the email stack off the auth module's hot path.
    const { sendEmail } = await import('@/lib/email/send');
    const { getAuthOtpHtml, getAuthOtpSubject, getAuthOtpText } = await import(
      '@/lib/email/templates/auth-otp'
    );
    const result = await sendEmail({
      stream: 'transactional',
      purpose: 'auth-otp',
      ...(otpRequestId && { otpRequestId }),
      consent: 'auth-request',
      to: input.email,
      subject: getAuthOtpSubject(),
      text: getAuthOtpText({ otpCode: input.otp }),
      html: getAuthOtpHtml({ otpCode: input.otp }),
    });
    if (!result.success) {
      throw new Error('Email OTP was not sent');
    }
    logOutcome('sent', input);
  } catch {
    if (otpRequestId) await tracker?.recordSendFailure(otpRequestId);
    logOutcome('failed', input);
    const error = new Error('Email OTP was not sent');
    await captureError('Email OTP send failed', error, {
      type: input.type,
      operation: 'sendVerificationOTP',
    });
    throw error;
  }
}
