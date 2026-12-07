import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  baseEvent,
  createSignedHeaders,
  mockAddSuppression,
  mockCaptureCriticalError,
  mockDatabase,
  mockGetCreatorByMessageId,
  mockHeaders,
  mockInsert,
  mockLogDelivery,
  mockLoggerWarn,
  mockRecordBounce,
  mockRecordDelivery,
  mockStopEnrollmentsForEmail,
  mockUpdate,
  resetResendFixtures,
  setCalls,
  signPayload,
} from './resend-route-fixtures';

describe('POST /api/webhooks/resend', () => {
  beforeEach(() => {
    resetResendFixtures();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-24T00:01:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns 400 when required SVix headers are missing', async () => {
    mockHeaders.mockResolvedValue(new Headers());

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body: JSON.stringify({ type: 'email.delivered', data: {} }),
      }) as never
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Missing webhook headers',
    });
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Missing Resend webhook headers',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/webhooks/resend',
      })
    );
  });

  it('rejects stale SVix timestamps before parsing or recording the event', async () => {
    const body = JSON.stringify(baseEvent());
    const staleTimestamp = Math.floor(Date.now() / 1000) - 10 * 60;
    mockHeaders.mockResolvedValue(
      new Headers({
        'svix-id': 'evt_stale',
        'svix-timestamp': String(staleTimestamp),
        'svix-signature': signPayload(body, staleTimestamp, 'evt_stale'),
      })
    );

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Invalid signature' });
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Invalid Resend webhook signature',
      expect.any(Error),
      expect.objectContaining({ route: '/api/webhooks/resend' })
    );
  });

  it('records and processes delivered events once', async () => {
    mockGetCreatorByMessageId.mockResolvedValue('creator_123');
    const body = JSON.stringify(baseEvent());
    mockHeaders.mockResolvedValue(createSignedHeaders(body));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockRecordDelivery).toHaveBeenCalledWith('creator_123');
    expect(mockLogDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'email',
        recipientEmail: 'fan@example.com',
        status: 'delivered',
        providerMessageId: 'email_123',
        metadata: { creatorProfileId: 'creator_123' },
      })
    );
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it('returns idempotent success without side effects for already processed events', async () => {
    mockDatabase({ processed: true });
    const body = JSON.stringify(baseEvent());
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_processed'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      status: 'already_processed',
    });
    expect(mockLogDelivery).not.toHaveBeenCalled();
    expect(mockAddSuppression).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('keeps concurrent delivery retryable without running duplicate effects', async () => {
    const { updateChain } = mockDatabase({ claimAcquired: false });
    const body = JSON.stringify(baseEvent());
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_processing'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toEqual({
      error: 'Webhook processing in progress',
    });
    expect(setCalls(updateChain)).toEqual([
      expect.objectContaining({
        processedAt: expect.any(Date),
        error: null,
      }),
    ]);
    expect(mockRecordDelivery).not.toHaveBeenCalled();
    expect(mockLogDelivery).not.toHaveBeenCalled();
    expect(mockAddSuppression).not.toHaveBeenCalled();
    expect(mockStopEnrollmentsForEmail).not.toHaveBeenCalled();
  });

  it('acknowledges a duplicate completed during its claim attempt', async () => {
    mockDatabase({
      claimAcquired: false,
      processedAfterClaim: true,
    });
    const body = JSON.stringify(baseEvent());
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_just_done'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      status: 'already_processed',
    });
    expect(mockRecordDelivery).not.toHaveBeenCalled();
    expect(mockLogDelivery).not.toHaveBeenCalled();
  });

  it('fails closed when lease ownership is lost before completion', async () => {
    mockDatabase({ completionOwned: false });
    const body = JSON.stringify(baseEvent());
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_lease_lost'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Webhook processing failed',
    });
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Resend webhook processing failed',
      expect.objectContaining({
        message: expect.stringContaining('lease ownership was lost'),
      }),
      expect.objectContaining({ eventId: 'evt_lease_lost' })
    );
  });

  it('suppresses soft bounces, stops enrollments, and attributes creator reputation', async () => {
    mockGetCreatorByMessageId.mockResolvedValue('creator_456');
    mockRecordBounce.mockResolvedValue({
      statusChanged: true,
      newStatus: 'warning',
      metrics: { bounceRate: 0.12 },
    });
    const body = JSON.stringify(
      baseEvent({
        type: 'email.bounced',
        data: {
          email_id: 'email_bounce',
          from: 'artist@example.com',
          to: ['fan@example.com', 'other@example.com'],
          subject: 'Release update',
          created_at: '2026-05-24T00:00:00.000Z',
          bounce: {
            message: 'Mailbox full, try again later',
            diagnostic_code: '452',
          },
        },
      })
    );
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_bounce'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(mockAddSuppression).toHaveBeenCalledTimes(2);
    expect(mockAddSuppression).toHaveBeenCalledWith(
      'fan@example.com',
      'soft_bounce',
      'webhook',
      expect.objectContaining({
        sourceEventId: 'evt_bounce',
        metadata: expect.objectContaining({
          bounceCode: '452',
          bounceMessage: 'Mailbox full, try again later',
        }),
        expiresAt: expect.any(Date),
      })
    );
    expect(mockRecordBounce).toHaveBeenCalledWith('creator_456');
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      '[Resend Webhook] Creator reputation changed to warning',
      expect.objectContaining({
        creatorProfileId: 'creator_456',
        bounceRate: 0.12,
        eventId: 'evt_bounce',
      })
    );
    expect(mockLogDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientEmail: 'fan@example.com',
        status: 'bounced',
        metadata: expect.objectContaining({
          creatorProfileId: 'creator_456',
          eventType: 'email.bounced',
        }),
      })
    );
    expect(mockStopEnrollmentsForEmail).toHaveBeenCalledWith(
      'fan@example.com',
      'bounced',
      { throwOnError: true }
    );
  });

  it('logs open and click events as delivered engagement signals', async () => {
    const body = JSON.stringify(
      baseEvent({
        type: 'email.clicked',
        data: {
          email_id: 'email_click',
          from: 'artist@example.com',
          to: ['fan@example.com'],
          subject: 'Release update',
          created_at: '2026-05-24T00:00:00.000Z',
          click: {
            link: 'https://jov.ie/tim',
            user_agent: 'Mozilla/5.0',
          },
        },
      })
    );
    mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_click'));

    const { POST } = await import('@/app/api/webhooks/resend/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/resend', {
        method: 'POST',
        body,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(mockLogDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'email',
        recipientEmail: 'fan@example.com',
        status: 'delivered',
        providerMessageId: 'email_click',
        metadata: expect.objectContaining({
          eventType: 'email.clicked',
          engagementType: 'click',
          clickLink: 'https://jov.ie/tim',
          clickUserAgent: 'Mozilla/5.0',
        }),
      })
    );
  });

  describe('fails loud when a bounce or complaint cannot be persisted', () => {
    function bounceBody(to = ['fan@example.com']) {
      return JSON.stringify(
        baseEvent({
          type: 'email.bounced',
          data: {
            email_id: 'email_bounce',
            from: 'artist@example.com',
            to,
            subject: 'Release update',
            created_at: '2026-05-24T00:00:00.000Z',
            bounce: { message: 'User unknown', diagnostic_code: '550' },
          },
        })
      );
    }

    async function post(body: string) {
      mockHeaders.mockResolvedValue(createSignedHeaders(body, 'evt_fail'));
      const { POST } = await import('@/app/api/webhooks/resend/route');
      return POST(
        new Request('https://example.com/api/webhooks/resend', {
          method: 'POST',
          body,
        }) as never
      );
    }

    it('never acknowledges a bounce whose suppression write failed', async () => {
      const { updateChain } = mockDatabase();
      mockGetCreatorByMessageId.mockResolvedValue('creator_456');
      mockAddSuppression.mockResolvedValue({
        success: false,
        error: 'connection terminated',
      });

      const response = await post(bounceBody());

      // Svix retries non-2xx deliveries; a 200 here would lose the bounce.
      expect(response.status).toBe(500);
      // Retried in-process before giving up.
      expect(mockAddSuppression).toHaveBeenCalledTimes(3);
      const writes = setCalls(updateChain);
      expect(writes.some(write => write.processed === true)).toBe(false);
      // Dead-lettered on the stored event row for replay and audit.
      expect(writes).toContainEqual(
        expect.objectContaining({
          error: expect.stringContaining('suppression'),
          processedAt: null,
        })
      );
      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Resend webhook processing failed',
        expect.anything(),
        expect.objectContaining({ eventId: 'evt_fail' })
      );
      // Non-idempotent side effects wait until suppression is durable.
      expect(mockRecordBounce).not.toHaveBeenCalled();
    });

    it('treats a thrown suppression write the same way', async () => {
      const { updateChain } = mockDatabase();
      mockAddSuppression.mockRejectedValue(new Error('db down'));

      const response = await post(bounceBody());

      expect(response.status).toBe(500);
      expect(
        setCalls(updateChain).some(write => write.processed === true)
      ).toBe(false);
    });

    it('retries a transient suppression failure, then acknowledges', async () => {
      const { updateChain } = mockDatabase();
      mockAddSuppression
        .mockResolvedValueOnce({ success: false, error: 'timeout' })
        .mockResolvedValue({ success: true, alreadyExists: false });

      const response = await post(bounceBody());

      expect(response.status).toBe(200);
      expect(mockAddSuppression).toHaveBeenCalledTimes(2);
      expect(setCalls(updateChain)).toContainEqual(
        expect.objectContaining({ processed: true })
      );
    });

    it('never acknowledges when campaign enrollments could not be stopped', async () => {
      const { updateChain } = mockDatabase();
      mockStopEnrollmentsForEmail.mockRejectedValue(new Error('db down'));

      const response = await post(bounceBody());

      expect(response.status).toBe(500);
      expect(mockStopEnrollmentsForEmail).toHaveBeenCalledWith(
        'fan@example.com',
        'bounced',
        { throwOnError: true }
      );
      expect(
        setCalls(updateChain).some(write => write.processed === true)
      ).toBe(false);
    });
  });
});
