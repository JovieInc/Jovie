// @vitest-environment node
import { randomInt } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { emailOTP } from 'better-auth/plugins';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runGateway } from '@/lib/email/gateway/core';
import type { StreamEmailRequest } from '@/lib/email/gateway/policy';
import { resendTransport } from '@/lib/email/gateway/resend-transport';
import { type Emulators, startEmulators } from '@/tests/emulate/kit';
import { sendEmailOtp } from './email-otp-sender';

const appUrl = 'http://localhost:3000';
const email = 'e2e+artist@example.com';
let kit: Emulators;
const { env } = vi.hoisted(() => ({ env: { RESEND_API_KEY: 're_local' } }));
vi.mock('@/lib/env-server', () => ({ env, isTestEnv: () => true }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
let replay = false;
let refuse = false;
let slow: Promise<void> | undefined;
const ids: string[] = [];

// Keep the real template, gateway policy and transport. Replace only external
// policy stores and inject a stable key when simulating a transport retry.
vi.mock('@/lib/email/gateway', () => ({
  sendStreamEmail: (request: StreamEmailRequest) =>
    runGateway(request, {
      env: {},
      mailingAddress: null,
      entityName: 'Jovie',
      transport: {
        ...resendTransport,
        async send(message) {
          const prepared = replay
            ? { ...message, idempotencyKey: crypto.randomUUID() }
            : message;
          const first = await resendTransport.send(prepared);
          if (replay && first.ok) {
            const second = await resendTransport.send(prepared);
            if (!second.ok || !first.messageId || !second.messageId)
              throw new Error('Replay failed');
            ids.push(first.messageId, second.messageId);
          }
          return first;
        },
      },
      testRecipientBlock: () => null,
      readPause: async () => null,
      cardStatus: async () => 'not-required',
      suppression: async () => ({ suppressed: false }),
      rateLimited: async () => false,
      record: vi.fn(),
      onViolation: vi.fn(),
    }),
}));

const started = vi.fn();
beforeAll(async () => {
  kit = await startEmulators({ services: ['resend'], appUrl });
  const base = kit.url('resend');
  env.RESEND_API_KEY = kit.env.RESEND_API_KEY ?? 're_local';
  vi.stubEnv('RESEND_BASE_URL', base);
  const localFetch = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.origin !== base && url.origin !== 'https://api.resend.com')
        throw new Error('Unexpected outbound request');
      if (req.method === 'POST') {
        started();
        await slow;
        // A malformed recipient payload makes the stand-in itself refuse the send.
        if (refuse)
          return localFetch(base + '/emails', {
            method: 'POST',
            headers: req.headers,
            body: JSON.stringify({ ...(await req.json()), to: [] }),
            redirect: 'error',
          });
      }
      return localFetch(base + url.pathname, {
        method: req.method,
        headers: req.headers,
        body: req.method === 'POST' ? await req.text() : undefined,
        redirect: 'error',
      });
    }
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await kit?.close();
});
beforeEach(async () => {
  await kit.reset();
  started.mockClear();
  ids.length = 0;
  slow = undefined;
  replay = false;
  refuse = false;
});

function authServer() {
  return betterAuth({
    baseURL: appUrl,
    secret: crypto.randomUUID(),
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    plugins: [emailOTP({ sendVerificationOTP: sendEmailOtp })],
  });
}
async function inbox() {
  const response = await fetch(kit.url('resend') + '/emails', {
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY },
  });
  expect(response.ok).toBe(true);
  return (await response.json()).data as {
    to: string[];
    text: string;
    id: string;
  }[];
}
it('signs up and signs back in using only codes delivered by Resend', async () => {
  const { api } = authServer();
  const users = [];
  for (const count of [1, 2]) {
    const previous = await inbox();
    await api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    const messages = await inbox();
    expect(messages).toHaveLength(count);
    const delivered = messages.find(
      item =>
        item.to.includes(email) && !previous.some(old => old.id === item.id)
    );
    const otp = delivered?.text.match(/\b\d{6}\b/)?.[0];
    if (!otp) throw new Error('No new sign-in code delivered');
    const result = await api.signInEmailOTP({ body: { email, otp } });
    expect(result.user.emailVerified).toBe(true);
    expect(result.token).toBeTruthy();
    users.push(result.user.id);
  }
  expect(users[1]).toBe(users[0]);
});
it('waits for a slow send before reporting success', async () => {
  let release = () => {};
  slow = new Promise<void>(resolve => {
    release = resolve;
  });
  let done = false;
  const pending = authServer()
    .api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
    .finally(() => {
      done = true;
    });
  try {
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    expect(await inbox()).toHaveLength(0);
    expect(done).toBe(false);
  } finally {
    release();
  }
  await pending;
  expect(await inbox()).toHaveLength(1);
});
it('rejects a refused send without delivering a code', async () => {
  refuse = true;
  await expect(
    sendEmailOtp({
      email,
      type: 'sign-in',
      otp: String(randomInt(100000, 1000000)),
    })
  ).rejects.toThrow('Email OTP was not sent');
  expect(started).toHaveBeenCalled();
  expect(await inbox()).toHaveLength(0);
});
it('delivers once when retrying with the same idempotency key', async () => {
  replay = true;
  await authServer().api.sendVerificationOTP({
    body: { email, type: 'sign-in' },
  });
  const messages = await inbox();
  expect(messages).toHaveLength(1);
  expect(ids).toEqual([messages[0].id, messages[0].id]);
});
