// @vitest-environment node
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: {} }));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(async () => undefined),
  captureWarning: vi.fn(),
}));

import { emailOtpAtRest } from './ba-secret-keys';
import { OTP_NOT_SENT, OTP_SEND_UNCONFIRMED } from './email-code-errors';
import { OtpSendError } from './email-otp-sender';
import { otpSendFailure, reportSendFailure } from './otp-send-failure';

const ARTIST = 'artist@example.com';

/** The real Better Auth handler, so an upgrade that changes it fails here. */
function createAuth() {
  const inbox: string[] = [];
  // What the email provider does with the next codes.
  const provider: { error: Error | null; delivers: boolean } = {
    error: null,
    delivers: true,
  };
  const auth = betterAuth({
    baseURL: 'http://localhost:3100',
    secret: 'local-send-failure-secret-at-least-thirty-two-characters',
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    rateLimit: { enabled: false },
    plugins: [
      emailOTP({
        storeOTP: emailOtpAtRest,
        sendVerificationOTP: ({ otp }, ctx) =>
          reportSendFailure(ctx, async () => {
            if (provider.delivers) inbox.push(otp);
            if (provider.error) throw provider.error;
          }),
      }),
      otpSendFailure(),
    ],
  });
  const post = (path: string, body: object) =>
    auth.handler(
      new Request(`http://localhost:3100/api/auth${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3100',
        },
        body: JSON.stringify(body),
      })
    );
  return {
    inbox,
    provider,
    post,
    send: () =>
      post('/email-otp/send-verification-otp', {
        email: ARTIST,
        type: 'sign-in',
      }),
    signIn: (otp: string) => post('/sign-in/email-otp', { email: ARTIST, otp }),
  };
}

describe('a sign-in code email that fails', () => {
  it.each([
    ['the provider refused it', new OtpSendError(false)],
    ['the sender broke', new Error('boom')],
  ])('answers an error when %s', async (_case, error) => {
    const { provider, send } = createAuth();
    Object.assign(provider, { error, delivers: false });
    const failed = await send();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: OTP_NOT_SENT });
  });

  it('keeps a code that arrives after the provider timed out', async () => {
    const { inbox, provider, send, signIn } = createAuth();
    provider.error = new OtpSendError(true);
    const unconfirmed = await send();
    expect(unconfirmed.status).toBe(503);
    expect(await unconfirmed.json()).toMatchObject({
      code: OTP_SEND_UNCONFIRMED,
    });
    expect((await signIn(inbox[0])).status).toBe(200);
  });

  it('sends the next code at once and signs in with it', async () => {
    const { inbox, provider, send, signIn } = createAuth();
    Object.assign(provider, {
      error: new OtpSendError(false),
      delivers: false,
    });
    expect((await send()).status).toBe(503);
    Object.assign(provider, { error: null, delivers: true });
    expect((await send()).status).toBe(200);
    expect((await signIn(inbox[0])).status).toBe(200);
  });

  it.each(['forget-password', 'email-verification'])(
    'does not tell a stranger which addresses have an account (%s)',
    async type => {
      const { inbox, provider, post, send, signIn } = createAuth();
      await send();
      expect((await signIn(inbox[0])).status).toBe(200);
      Object.assign(provider, {
        error: new OtpSendError(false),
        delivers: false,
      });
      const ask = async (email: string) => {
        const answer = await post('/email-otp/send-verification-otp', {
          email,
          type,
        });
        return { status: answer.status, body: await answer.json() };
      };
      expect(await ask(ARTIST)).toEqual(await ask('nobody@example.com'));
    }
  );

  it('leaves a code that was sent alone', async () => {
    const { inbox, send } = createAuth();
    expect((await send()).status).toBe(200);
    expect(inbox).toHaveLength(1);
  });
});
