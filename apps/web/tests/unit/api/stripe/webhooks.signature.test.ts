/**
 * Stripe Webhooks Tests - Signature Verification
 */
import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRevenueFailure = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockRevenueFailure,
}));

import {
  mockCaptureCriticalError,
  mockConstructEvent,
  mockGetHandler,
  mockGetPlanFromPriceId,
  setSkipProcessing,
} from './webhooks.test-utils';

// Matches the mocked STRIPE_WEBHOOK_SECRET in webhooks.test-utils.ts.
const expectedSecretFingerprint = createHash('sha256')
  .update('whsec_test')
  .digest('hex')
  .slice(0, 12);

const { POST } = await import('@/app/api/stripe/webhooks/route');
const { env: mockEnv } = (await import('@/lib/env-server')) as unknown as {
  env: Record<string, string | undefined>;
};

const CANARY_SECRET = 'whsec_canary_test';

function signedRequest(body = '{"id":"evt_canary"}') {
  return new NextRequest('http://localhost:3000/api/stripe/webhooks', {
    method: 'POST',
    body,
    headers: { 'stripe-signature': 't=1725123456,v1=abc' },
  });
}

/** constructEvent that only accepts the canary secret. */
function acceptOnlyCanarySecret(livemode: boolean) {
  mockConstructEvent.mockImplementation(
    (_body: string, _sig: string, secret: string) => {
      if (secret !== CANARY_SECRET) {
        throw new SyntaxError('Invalid signature');
      }
      return {
        id: 'evt_canary',
        type: 'customer.created',
        livemode,
        created: 1725123456,
        data: { object: { id: 'cus_canary' } },
      };
    }
  );
}

describe('/api/stripe/webhooks - Signature Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setSkipProcessing(false);
    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockGetHandler.mockReturnValue(null);
  });

  it('returns 400 when signature header is missing', async () => {
    const request = new NextRequest(
      'http://localhost:3000/api/stripe/webhooks',
      {
        method: 'POST',
        body: 'test-body',
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error).toBe('Missing signature');
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });

  it('returns 400 when signature is invalid', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new SyntaxError('Invalid signature');
    });

    const request = new NextRequest(
      'http://localhost:3000/api/stripe/webhooks',
      {
        method: 'POST',
        body: 'test-body',
        headers: { 'stripe-signature': 'sig_invalid' },
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error).toBe('Invalid signature');
    expect(mockRevenueFailure).toHaveBeenCalledExactlyOnceWith({
      reportingOwner: 'webhook-route',
      stage: 'webhook',
      failureCode: 'invalid_signature',
      severity: 'unknown',
    });
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Invalid Stripe webhook signature',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/stripe/webhooks',
        error_class: 'stripe_signature_verification_failed',
        endpointMode: 'test',
        webhookSecretFingerprint: expectedSecretFingerprint,
      })
    );
  });

  it('attaches unverified event ID and signature metadata for attribution', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new SyntaxError('Invalid signature');
    });

    const request = new NextRequest(
      'http://localhost:3000/api/stripe/webhooks',
      {
        method: 'POST',
        body: '{"id":"evt_unverified_123","type":"invoice.paid"}',
        headers: { 'stripe-signature': 't=1725123456,v1=abc,v1=def' },
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Invalid Stripe webhook signature',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/stripe/webhooks',
        unverifiedEventId: 'evt_unverified_123',
        signatureTimestamp: '1725123456',
        signatureSchemeCount: 2,
        endpointMode: 'test',
      })
    );
  });

  it('omits the unverified event ID when the body is not JSON', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new SyntaxError('Invalid signature');
    });

    const request = new NextRequest(
      'http://localhost:3000/api/stripe/webhooks',
      {
        method: 'POST',
        body: 'not-json',
        headers: { 'stripe-signature': 'sig_invalid' },
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Invalid Stripe webhook signature',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/stripe/webhooks',
        unverifiedEventId: undefined,
        endpointMode: 'test',
      })
    );
  });

  describe('staging canary signer (JOV-16080)', () => {
    beforeEach(() => {
      mockEnv.STRIPE_CANARY_WEBHOOK_SECRET = CANARY_SECRET;
      mockEnv.STRIPE_SECRET_KEY = 'sk_test_mock';
      mockEnv.VERCEL_ENV = 'preview';
      setSkipProcessing(true);
    });

    afterEach(() => {
      delete mockEnv.STRIPE_CANARY_WEBHOOK_SECRET;
      delete mockEnv.VERCEL_ENV;
      mockEnv.STRIPE_SECRET_KEY = 'sk_test_mock';
    });

    it('accepts a test-mode event signed with the canary secret on staging', async () => {
      acceptOnlyCanarySecret(false);
      const response = await POST(signedRequest());
      expect(response.status).not.toBe(400);
      expect(mockConstructEvent).toHaveBeenCalledTimes(2);
      expect(mockConstructEvent).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.any(String),
        CANARY_SECRET
      );
      expect(mockCaptureCriticalError).not.toHaveBeenCalledWith(
        'Invalid Stripe webhook signature',
        expect.anything(),
        expect.anything()
      );
    });

    it('rejects a livemode event even when the canary secret verifies it', async () => {
      acceptOnlyCanarySecret(true);
      const response = await POST(signedRequest());
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe('Invalid signature');
    });

    it('ignores the canary secret on production', async () => {
      mockEnv.VERCEL_ENV = 'production';
      acceptOnlyCanarySecret(false);
      const response = await POST(signedRequest());
      expect(response.status).toBe(400);
      expect(mockConstructEvent).toHaveBeenCalledTimes(1);
    });

    it('ignores the canary secret when the Stripe key is live', async () => {
      mockEnv.STRIPE_SECRET_KEY = 'sk_live_mock';
      acceptOnlyCanarySecret(false);
      const response = await POST(signedRequest());
      expect(response.status).toBe(400);
      expect(mockConstructEvent).toHaveBeenCalledTimes(1);
    });

    it('reports the primary secret fingerprint when neither secret verifies', async () => {
      mockConstructEvent.mockImplementation(() => {
        throw new SyntaxError('Invalid signature');
      });
      const response = await POST(signedRequest());
      expect(response.status).toBe(400);
      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Invalid Stripe webhook signature',
        expect.any(Error),
        expect.objectContaining({
          webhookSecretFingerprint: expectedSecretFingerprint,
        })
      );
    });
  });
});
