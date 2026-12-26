import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/webhooks/resend-inbound/route';

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  critical: vi.fn(),
  fetch: vi.fn(),
  select: vi.fn(),
}));
const testWebhookSecret = vi.hoisted(() =>
  Buffer.from('synthetic-test-signing-key').toString('base64')
);

vi.mock('@/lib/customer-voice/inbound-email.server', () => ({
  CUSTOMER_VOICE_EMAIL_LOCAL_PARTS: new Set(['support']),
  captureInboundSupportEmail: mocks.capture,
}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/env-server', () => ({
  env: {
    RESEND_INBOUND_WEBHOOK_SECRET: testWebhookSecret,
    RESEND_RECEIVING_API_KEY: 'fixture-receiving-key',
  },
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mocks.critical,
}));
vi.mock('@/lib/http/server-fetch', () => ({
  ServerFetchTimeoutError: class extends Error {},
  serverFetch: mocks.fetch,
}));

function signPayload(rawBody: string, timestamp: string) {
  const signature = createHmac(
    'sha256',
    Buffer.from(testWebhookSecret, 'base64')
  )
    .update(`${timestamp}.${rawBody}`)
    .digest('base64');
  return `v1,${signature}`;
}

describe('public support mail', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.fetch.mockResolvedValue(
      Response.json({ html: '<p>Fixture message</p>' })
    );
    mocks.capture.mockResolvedValue(true);
  });

  async function deliver() {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const body = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 'support_fixture_1',
        from: 'fixture@example.test',
        to: ['different@example.test'],
        cc: ['support@jov.ie'],
        subject: 'Fixture subject',
      },
    });
    return POST(
      new NextRequest('http://localhost/api/webhooks/resend-inbound', {
        method: 'POST',
        body,
        headers: {
          'svix-timestamp': timestamp,
          'svix-signature': signPayload(body, timestamp),
        },
      })
    );
  }

  it('captures the support recipient even when it is not first, before acknowledging', async () => {
    const capture = Promise.withResolvers<boolean>();
    const called = Promise.withResolvers<unknown>();
    mocks.capture.mockImplementation(input => {
      called.resolve(input);
      return capture.promise;
    });
    const response = deliver();
    try {
      await expect(
        Promise.race([called.promise, response.then(() => null)])
      ).resolves.toEqual(
        expect.objectContaining({
          localPart: 'support',
          supportReceiptId: 'support_fixture_1',
          text: 'Fixture message',
        })
      );
    } finally {
      capture.resolve(true);
    }
    expect((await response).status).toBe(200);
  });

  it.each(['fetch', 'capture'] as const)(
    'requests a retry and alerts on %s failure',
    async stage => {
      if (stage === 'fetch') {
        mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
      } else {
        mocks.capture.mockResolvedValueOnce(false);
      }
      expect((await deliver()).status).toBe(503);
      expect(mocks.critical).toHaveBeenCalledExactlyOnceWith(
        'Support mail did not reach the Ovie inbox',
        expect.any(Error),
        { emailId: 'support_fixture_1', stage }
      );
    }
  );
});
