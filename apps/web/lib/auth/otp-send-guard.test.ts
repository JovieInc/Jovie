// @vitest-environment node
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: {} }));
const captureError = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/lib/error-tracking', () => ({
  captureError,
  captureWarning: vi.fn(),
}));

import { emailOtpAtRest } from './ba-secret-keys';
import { RECENT_CODE_STILL_VALID } from './email-code-errors';
import {
  deliverOtp,
  MAX_LIVE_CODES_PER_RECIPIENT,
  otpSendGuard,
} from './otp-send-guard';

const ARTIST = 'artist@example.com';

function createAuth() {
  const inbox: { email: string; otp: string }[] = [];
  const outage = { on: false };
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    baseURL: 'http://localhost:3100',
    secret: 'local-recipient-limit-secret-at-least-thirty-two-characters',
    database: memoryAdapter(db),
    rateLimit: { enabled: false },
    plugins: [
      emailOTP({
        expiresIn: 600,
        allowedAttempts: 5,
        storeOTP: emailOtpAtRest,
        sendVerificationOTP: (input, ctx) =>
          deliverOtp(input, ctx, async ({ email, otp }) => {
            if (outage.on) throw new Error('Email OTP was not sent');
            inbox.push({ email, otp });
          }),
      }),
      otpSendGuard(),
    ],
  });
  const post = (path: string, body: object, ip = '203.0.113.7') =>
    auth.handler(
      new Request(`http://localhost:3100/api/auth${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3100',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify(body),
      })
    );
  const send = (email = ARTIST, ip?: string) =>
    post('/email-otp/send-verification-otp', { email, type: 'sign-in' }, ip);
  const signIn = (otp: string, email = ARTIST) =>
    post('/sign-in/email-otp', { email, otp });
  return { db, inbox, outage, send, signIn };
}

async function fill(send: (email?: string, ip?: string) => Promise<Response>) {
  for (let i = 0; i < MAX_LIVE_CODES_PER_RECIPIENT; i++) {
    vi.advanceTimersByTime(1000);
    expect((await send(ARTIST, `198.51.100.${i}`)).status).toBe(200);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date('2027-01-02T18:00:00Z'),
  });
});
afterEach(() => vi.useRealTimers());

describe('sign-in code limit per address', () => {
  it('lets a person ask for a second code and sign in with it', async () => {
    const { inbox, send, signIn } = createAuth();
    expect((await send()).status).toBe(200);
    vi.advanceTimersByTime(30_000);
    expect((await send()).status).toBe(200);
    expect(inbox).toHaveLength(2);
    expect((await signIn(inbox[1].otp)).status).toBe(200);
  });

  it('stops codes to one address whatever connections ask, and the newest code still signs in', async () => {
    const { inbox, send, signIn } = createAuth();
    await fill(send);
    const refused = await send(ARTIST.toUpperCase(), '192.0.2.99');
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      code: RECENT_CODE_STILL_VALID,
    });
    expect(inbox).toHaveLength(MAX_LIVE_CODES_PER_RECIPIENT);
    expect((await signIn(inbox.at(-1)?.otp ?? '')).status).toBe(200);
    // Signing in clears the count.
    expect((await send()).status).toBe(200);
  });

  it('leaves every other address alone', async () => {
    const { send } = createAuth();
    await fill(send);
    expect((await send('someone-else@example.com')).status).toBe(200);
  });

  it('never refuses once the newest code has expired', async () => {
    const { send } = createAuth();
    await fill(send);
    vi.advanceTimersByTime(600_001);
    expect((await send()).status).toBe(200);
  });

  it('never refuses after the newest code ran out of attempts', async () => {
    const { send, signIn } = createAuth();
    await fill(send);
    for (let i = 0; i < 6; i++) await signIn('not-it');
    expect((await send()).status).toBe(200);
  });

  it('answers an error when the code email fails, so the form does not say it was sent', async () => {
    const { db, outage, send } = createAuth();
    outage.on = true;
    const failed = await send();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ code: 'OTP_NOT_SENT' });
    expect(db.verification).toHaveLength(0);
  });

  it('does not count codes an email outage kept from the inbox', async () => {
    const { db, inbox, outage, send, signIn } = createAuth();
    expect((await send()).status).toBe(200);
    outage.on = true;
    for (let i = 0; i < MAX_LIVE_CODES_PER_RECIPIENT + 2; i++) {
      vi.advanceTimersByTime(1000);
      expect((await send()).status).toBe(503);
    }
    expect(db.verification).toHaveLength(1);
    // The code that did arrive works again, because the unsent ones are gone.
    expect((await signIn(inbox[0].otp)).status).toBe(200);
    outage.on = false;
    expect((await send()).status).toBe(200);
  });

  it('sends when the count cannot be read', async () => {
    const { db, inbox, send } = createAuth();
    await fill(send);
    const rows = db.verification;
    let reads = 0;
    Object.defineProperty(db, 'verification', {
      get: () => {
        if (reads++ === 0) throw new Error('database unavailable');
        return rows;
      },
    });
    expect((await send()).status).toBe(200);
    expect(inbox).toHaveLength(MAX_LIVE_CODES_PER_RECIPIENT + 1);
    expect(captureError).toHaveBeenCalledOnce();
  });

  it('skips canaries that are never mailed', async () => {
    const { send } = createAuth();
    for (let i = 0; i < MAX_LIVE_CODES_PER_RECIPIENT + 2; i++) {
      expect((await send('browse-ready+clerk_test@jov.ie')).status).toBe(200);
    }
  });
});
