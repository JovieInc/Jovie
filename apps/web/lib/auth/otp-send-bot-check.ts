import 'server-only';

import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { runAfterResponse } from '@/lib/customer-voice/after-response';
import {
  BOT_CHECK_TOKEN_HEADER,
  parseUnverifiedTurnstileToken,
} from '@/lib/turnstile/unverified-token';

/**
 * Log-only bot check on the email-code send request (JOV-17917).
 *
 * Tor-hosted browsers were requesting sign-in codes for other people's
 * addresses, a slow drip the 3/min/IP limit never reaches, and the bounces
 * land on the transactional stream. The form now sends an invisible
 * Turnstile token with every send. This plugin verifies it after the
 * response and records the outcome, so it never adds latency and never
 * blocks: a missing token, a failed token or a Cloudflare outage all let the
 * code go out. Blocking is a later, separate change once the recorded
 * outcomes show the check separates this traffic from real sign-ups.
 */

export const OTP_SEND_PATH = '/email-otp/send-verification-otp';
const DEV_BYPASS_TOKEN = 'local-dev-turnstile-bypass';

export type OtpSendBotCheckResult =
  | 'verified'
  | 'rejected'
  | 'unavailable'
  | 'missing'
  | 'bypassed';

export interface OtpSendBotCheckInput {
  readonly token: string | null;
  readonly email: string | null;
  readonly ip: string | null;
  readonly hostname: string | null;
  readonly userAgent: string | null;
}

export interface OtpSendBotCheckRecord {
  readonly result: OtpSendBotCheckResult;
  readonly reason: string;
  readonly client_status: string;
  readonly ua_class: string;
  readonly cohort: string;
}

/** Verify the token and record one `auth_otp_bot_check` row. Never throws. */
export async function checkOtpSendBotToken(
  input: OtpSendBotCheckInput
): Promise<OtpSendBotCheckRecord> {
  const [verify, botCheck, analytics, email] = await Promise.all([
    import('@/lib/turnstile/verify'),
    import('@/lib/turnstile/onboarding-bot-check.server'),
    import('@/lib/server-analytics'),
    import('@/lib/utils/email'),
  ]);

  const marker = parseUnverifiedTurnstileToken(input.token);
  let result: OtpSendBotCheckResult;
  let reason: string;
  if (!input.token) {
    result = 'missing';
    reason = 'no_header';
  } else if (marker) {
    result = 'missing';
    reason = 'client_unverified';
  } else if (input.token === DEV_BYPASS_TOKEN) {
    result = 'bypassed';
    reason = 'dev_bypass';
  } else if (!verify.isTurnstileConfigured()) {
    result = 'unavailable';
    reason = 'turnstile_not_configured';
  } else {
    const outcome = await verify.verifyTurnstileToken(
      input.token,
      input.ip,
      input.hostname
    );
    result = outcome.success
      ? 'verified'
      : verify.classifyTurnstileFailure(outcome);
    reason = outcome.success
      ? 'verified'
      : (outcome.errorCodes?.[0] ?? outcome.reason ?? 'unknown');
  }

  const record: OtpSendBotCheckRecord = {
    result,
    reason,
    client_status: marker ?? (input.token ? 'token' : 'none'),
    ua_class: botCheck.classifyBotCheckClient(input.userAgent),
    cohort: email.getAccountMetricCohort(input.email),
  };
  await analytics
    .trackServerEvent('auth_otp_bot_check', { ...record })
    .catch(() => undefined);
  return record;
}

function readEmail(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>).email;
  return typeof value === 'string' ? value : null;
}

function readHostname(headers: Headers): string | null {
  return (
    headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    headers.get('host') ||
    null
  );
}

/** Better Auth plugin: schedules the log-only check for each HTTP send. */
export function otpSendBotCheck(): BetterAuthPlugin {
  return {
    id: 'jovie-otp-send-bot-check',
    hooks: {
      before: [
        {
          matcher: context => context.path === OTP_SEND_PATH,
          handler: createAuthMiddleware(async ctx => {
            const request = ctx.request;
            if (!request) return;
            const { getClientIP } = await import('@/lib/rate-limit/utils');
            const headers = request.headers;
            const input: OtpSendBotCheckInput = {
              token: headers.get(BOT_CHECK_TOKEN_HEADER),
              email: readEmail(ctx.body),
              ip: getClientIP(request),
              hostname: readHostname(headers),
              userAgent: headers.get('user-agent'),
            };
            runAfterResponse(() => checkOtpSendBotToken(input));
          }),
        },
      ],
    },
  };
}
