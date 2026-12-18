import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  baseEvent,
  mockHeaders,
  mockInsert,
  mockWebhookConfig,
  resetResendFixtures,
} from './resend-route-fixtures';

/**
 * A webhook secret that is not canonical base64 used to be accepted: Node's
 * 'base64' decoder stops at the first invalid character and returns an empty
 * (or short) buffer without throwing, so any request signed with that
 * degenerate key verified.
 */
const BODY = JSON.stringify(baseEvent());
const EVENT_ID = 'msg_secret_encoding';
const TIMESTAMP = 1731705121;

const forgedKeys = {
  'a value outside the base64 alphabet': 'not!a!base64!secret',
  'a truncated value below the 16-byte floor': `whsec_${Buffer.from('synthetic-key').toString('base64')}`,
  'a prefix with no key after it': 'whsec_',
} as const;

function headerFor(key: Buffer, signatureVersion = 'v1') {
  const signature = createHmac('sha256', key)
    .update(`${EVENT_ID}.${TIMESTAMP}.${BODY}`)
    .digest('base64');
  return `${signatureVersion},${signature}`;
}

function headersFor(signature: string) {
  return new Headers({
    'svix-id': EVENT_ID,
    'svix-timestamp': String(TIMESTAMP),
    'svix-signature': signature,
  });
}

async function deliver(signature: string) {
  mockHeaders.mockResolvedValue(headersFor(signature));
  const { POST } = await import('@/app/api/webhooks/resend/route');
  return POST(
    new Request('https://example.com/api/webhooks/resend', {
      method: 'POST',
      body: BODY,
    }) as never
  );
}

describe('Resend webhook secret encoding', () => {
  beforeEach(() => {
    resetResendFixtures();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TIMESTAMP * 1000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(Object.entries(forgedKeys))(
    'rejects a signature forged with a key decoded from %s',
    async (_name, secret) => {
      mockWebhookConfig.RESEND_WEBHOOK_SECRET = secret;
      // Exactly what the verifier would have derived from this value.
      const decoded = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

      const response = await deliver(headerFor(decoded));

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Invalid signature' });
      expect(mockInsert).not.toHaveBeenCalled();
    }
  );

  it('still accepts a canonical unpadded secret', async () => {
    const key = Buffer.from('synthetic-webhook-key-1');
    mockWebhookConfig.RESEND_WEBHOOK_SECRET = `whsec_${key.toString('base64').replace(/=+$/, '')}`;

    const response = await deliver(headerFor(key));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(mockInsert).toHaveBeenCalledTimes(1);
  });
});
