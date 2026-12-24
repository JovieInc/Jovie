/**
 * Auth OTP Email Template (Clerk → Better Auth migration, client-flip commit ⑦).
 *
 * Sent via the `sendVerificationOTP` hook in `lib/auth/better-auth.ts` when a
 * user starts the email one-time-code sign-in/sign-up flow. Contains a 6-digit
 * OTP code valid for 10 minutes (matching the `emailOTP({ expiresIn: 600 })`
 * config in better-auth.ts).
 *
 * Deterministic E2E path: when `E2E_TEST_MODE=1` + test-email pattern, the
 * server returns `424242` and nothing is sent (better-auth.ts
 * `isDeterministicTestOtpEmail`).
 */

import {
  emailCode,
  emailFooterLine,
  emailParagraph,
  renderEmailLayout,
} from '../layout';

export interface AuthOtpTemplateData {
  /** 6-digit OTP code */
  otpCode: string;
}

const OTP_TTL_MINUTES = 10;

export function getAuthOtpSubject(): string {
  return 'Your Jovie sign-in code';
}

export function getAuthOtpText(data: AuthOtpTemplateData): string {
  return `Your Jovie verification code: ${data.otpCode}

Enter this code to sign in to your Jovie account. This code expires in ${OTP_TTL_MINUTES} minutes.

If you didn't request this, you can ignore this email.`;
}

export function getAuthOtpHtml(data: AuthOtpTemplateData): string {
  return renderEmailLayout({
    title: getAuthOtpSubject(),
    heading: 'Sign in to your account',
    bodyHtml: [
      emailCode(data.otpCode),
      emailParagraph(
        `Enter this code to sign in. This code expires in ${OTP_TTL_MINUTES} minutes.`,
        { tone: 'secondary' }
      ),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        "If you didn\'t request this, you can ignore this email."
      ),
    ],
  });
}
