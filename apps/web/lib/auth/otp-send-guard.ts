import 'server-only';

import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { captureError } from '@/lib/error-tracking';
import { isSyntheticCanaryRecipient, normalizeEmail } from '@/lib/utils/email';
import { emailOtpAtRest } from './ba-secret-keys';
import { RECENT_CODE_STILL_VALID } from './email-code-errors';
import { OTP_SEND_PATH } from './otp-send-bot-check';
import { isDeterministicTestOtpEmail } from './rate-limit-rules';

/**
 * Two rules for every email-code send (JOV-17917).
 *
 * 1. A code that was not sent is an error, not "check your email". Better Auth
 *    1.7 logs a failed `sendVerificationOTP` and still answers 200, so the form
 *    moved on to a code that never came. `deliverOtp` records the failure and
 *    the after hook turns that 200 into an error the form shows.
 *
 * 2. One address gets at most `MAX_LIVE_CODES_PER_RECIPIENT` unexpired codes.
 *    The 3/min limit counts connections, so requests spread over many
 *    connections could fill one inbox from `send.jov.ie`, the sender every
 *    sign-in depends on. The count is Better Auth's own stored codes, one row
 *    per send, so a send is refused only while the newest code in the inbox
 *    still works. Nobody can be locked out of an address, whoever asked for
 *    the earlier codes. Signing in or using up a code's attempts deletes the
 *    rows, which resets the count, and a code that was not sent is removed, so
 *    an email outage cannot use up the allowance.
 */
export const MAX_LIVE_CODES_PER_RECIPIENT = 5;

interface VerificationRow {
  readonly id: string;
  readonly value: string;
}

type AuthAdapter = GenericEndpointContext['context']['adapter'];

/** Requests whose code email failed, until the after hook answers them. */
const failedSends = new WeakSet<Request>();

/** Same identifier Better Auth's emailOTP plugin writes (`toOTPIdentifier`). */
function otpIdentifier(type: string, email: string): string {
  return `${type}-otp-${email.toLowerCase()}`;
}

/** Nothing is mailed to these, so they have no inbox to protect. */
function isNeverMailed(email: string): boolean {
  return (
    isDeterministicTestOtpEmail(email) ||
    isSyntheticCanaryRecipient(normalizeEmail(email))
  );
}

function readSendBody(body: unknown): { email: string; type: string } | null {
  if (typeof body !== 'object' || body === null) return null;
  const { email, type } = body as Record<string, unknown>;
  return typeof email === 'string' && typeof type === 'string'
    ? { email, type }
    : null;
}

/** Better Auth plugin: the per-address limit, and an error for a failed send. */
export function otpSendGuard(): BetterAuthPlugin {
  return {
    id: 'jovie-otp-send-guard',
    hooks: {
      before: [
        {
          matcher: context => context.path === OTP_SEND_PATH,
          handler: createAuthMiddleware(async ctx => {
            const body = readSendBody(ctx.body);
            if (!body || isNeverMailed(body.email)) return;
            let live: number;
            try {
              live = await ctx.context.adapter.count({
                model: 'verification',
                where: [
                  {
                    field: 'identifier',
                    value: otpIdentifier(body.type, body.email),
                  },
                  { field: 'expiresAt', operator: 'gt', value: new Date() },
                ],
              });
            } catch {
              // Sign-in matters more than this limit: without a count, send.
              await captureError(
                'OTP recipient limit unavailable',
                new Error('OTP recipient count failed'),
                { operation: 'otpSendGuard' }
              );
              return;
            }
            if (live < MAX_LIVE_CODES_PER_RECIPIENT) return;
            throw new APIError('TOO_MANY_REQUESTS', {
              code: RECENT_CODE_STILL_VALID,
              message: 'The newest code we sent still works.',
            });
          }),
        },
      ],
      after: [
        {
          matcher: context => context.path === OTP_SEND_PATH,
          handler: createAuthMiddleware(async ctx => {
            if (!ctx.request || !failedSends.delete(ctx.request)) return;
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'OTP_NOT_SENT',
              message: 'The code was not sent.',
            });
          }),
        },
      ],
    },
  };
}

interface OtpSend {
  readonly email: string;
  readonly type: string;
  readonly otp: string;
}

/** Runs the send. On failure, forgets the unsent code and fails the request. */
export async function deliverOtp(
  input: OtpSend,
  ctx: GenericEndpointContext | undefined,
  send: (input: OtpSend) => Promise<void>
): Promise<void> {
  try {
    await send(input);
  } catch (error) {
    if (ctx?.request) failedSends.add(ctx.request);
    if (ctx) await discardUnsentOtp(ctx.context.adapter, input);
    throw error;
  }
}

/**
 * Matches on the code itself, so a second request in flight never loses the
 * code it did receive. Best effort: the send failure is already reported.
 */
async function discardUnsentOtp(
  adapter: AuthAdapter,
  input: OtpSend
): Promise<void> {
  try {
    const rows = await adapter.findMany<VerificationRow>({
      model: 'verification',
      where: [
        { field: 'identifier', value: otpIdentifier(input.type, input.email) },
      ],
      sortBy: { field: 'createdAt', direction: 'desc' },
      limit: MAX_LIVE_CODES_PER_RECIPIENT + 1,
    });
    for (const row of rows) {
      const stored = row.value.slice(0, row.value.lastIndexOf(':'));
      if ((await emailOtpAtRest.decrypt(stored)) !== input.otp) continue;
      await adapter.delete({
        model: 'verification',
        where: [{ field: 'id', value: row.id }],
      });
      return;
    }
  } catch {
    await captureError(
      'Unsent OTP not discarded',
      new Error('Unsent OTP discard failed'),
      { operation: 'discardUnsentOtp' }
    );
  }
}
