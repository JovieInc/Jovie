import 'server-only';

import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { OTP_NOT_SENT, OTP_SEND_UNCONFIRMED } from './email-code-errors';
import { OtpSendError } from './email-otp-sender';
import { OTP_SEND_PATH } from './otp-send-bot-check';

/**
 * A code that was not sent is an error, not "check your email" (JOV-17917).
 *
 * Better Auth 1.7 logs a failed `sendVerificationOTP` and still answers 200,
 * so the form moved on to a code that never came. `reportSendFailure` records
 * the failure for the request and the plugin's after hook turns that 200 into
 * an error the form shows.
 *
 * A send that timed out may still have gone out, and its code works. It gets
 * its own error code, so the form can open the code step instead of hiding it.
 *
 * This needs the send awaited: `advanced.backgroundTasks` would answer first.
 *
 * Only `sign-in` sends answer with the error. Better Auth sends the other
 * types to existing accounts only, so an error there would tell a stranger
 * which addresses have one.
 */
const failedSends = new WeakMap<Request, { mayHaveSent: boolean }>();

/** Runs the send and remembers a failure for the request that asked for it. */
export async function reportSendFailure(
  ctx: GenericEndpointContext | undefined,
  send: () => Promise<void>
): Promise<void> {
  try {
    await send();
  } catch (error) {
    if (ctx?.request) {
      failedSends.set(ctx.request, {
        mayHaveSent: error instanceof OtpSendError && error.mayHaveSent,
      });
    }
    throw error;
  }
}

/** Better Auth plugin: answers an error when the code email failed. */
export function otpSendFailure(): BetterAuthPlugin {
  return {
    id: 'jovie-otp-send-failure',
    hooks: {
      after: [
        {
          matcher: context =>
            context.path === OTP_SEND_PATH && context.body?.type === 'sign-in',
          handler: createAuthMiddleware(async ctx => {
            const failure = ctx.request && failedSends.get(ctx.request);
            if (!failure) return;
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: failure.mayHaveSent ? OTP_SEND_UNCONFIRMED : OTP_NOT_SENT,
              message: 'The code email was not confirmed as sent.',
            });
          }),
        },
      ],
    },
  };
}
