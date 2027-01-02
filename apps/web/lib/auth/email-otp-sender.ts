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
 * "did the server receive and send it?" without guessing. The shared
 * `logger` is silent in production and Sentry logs are not enabled, so this
 * writes to the runtime log with `console.info` (Vercel runtime logs).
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

/** The code email failed. A provider timeout may still deliver it. */
export class OtpSendError extends Error {
  constructor(readonly mayHaveSent: boolean) {
    super('Email OTP was not sent');
    this.name = 'OtpSendError';
  }
}

type EmailOtpSendOutcome = 'sent' | 'skipped_test_email' | 'failed';

function logOutcome(
  outcome: EmailOtpSendOutcome,
  input: EmailOtpSendInput,
  detail: Record<string, unknown> = {}
): void {
  // One serialized line: object arguments can be flattened to `{}` by
  // runtime log forwarding.
  console.info(
    `[auth] email OTP send ${JSON.stringify({
      outcome,
      type: input.type,

      ...detail,
    })}`
  );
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
      throw new OtpSendError(result.mayHaveSent === true);
    }
    logOutcome('sent', input, { messageId: result.messageId });
  } catch (cause) {
    if (otpRequestId) await tracker?.recordSendFailure(otpRequestId);
    logOutcome('failed', input);
    // Never report the cause itself: provider errors can name the recipient.
    const error = new OtpSendError(
      cause instanceof OtpSendError && cause.mayHaveSent
    );
    await captureError('Email OTP send failed', error, {
      type: input.type,
      operation: 'sendVerificationOTP',
    });
    throw error;
  }
}
