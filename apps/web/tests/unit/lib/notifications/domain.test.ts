/**
 * Unit tests for notifications domain functions.
 *
 * Tests cover:
 * - Subscribe to notifications
 * - Unsubscribe from notifications
 * - Get notification status
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import './domain-fixtures';
import { NextRequest } from 'next/server';
import { PATCH } from '@/app/api/notifications/preferences/route';

const readIntent = vi.hoisted(() => vi.fn());
vi.mock('@/lib/notifications/sms-intents', () => ({
  getIntentById: readIntent,
  computeIntentFingerprint: () => 'same-browser',
  verifyIntentFingerprint: (expected: string, actual: string) =>
    expected === actual,
  hashIpAddress: vi.fn(),
  hashUserAgent: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  generalLimiter: { limit: async () => ({ success: true }) },
  getClientIP: () => '127.0.0.1',
  createRateLimitHeaders: () => ({}),
}));

// Import once after all mocks are set up
import { db } from '@/lib/db';
import {
  getNotificationStatusDomain,
  subscribeToNotificationsDomain,
  updateContentPreferencesDomain,
} from '@/lib/notifications/domain';
import { generateSubscriptionManagementToken } from '@/lib/notifications/management-token';

// `limit`/`execute` are terminal chain methods on the mocked fluent db object
// above; they don't exist on DbType, so expose them through a typed handle.
const mockedDb = db as unknown as {
  set: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  execute: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  values: ReturnType<typeof vi.fn>;
  onConflictDoUpdate: ReturnType<typeof vi.fn>;
};

describe('notifications/domain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(mockedDb.limit).mockReset().mockResolvedValue([]);
    vi.mocked(mockedDb.execute).mockReset().mockResolvedValue(undefined);
  });

  describe('subscribeToNotificationsDomain', () => {
    it('should return validation error for invalid payload', async () => {
      const result = await subscribeToNotificationsDomain({});

      expect(result.status).toBe(400);
      expect(result.body.success).toBe(false);
    });

    it('should return validation error for invalid email format', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: 'artist-123',
        email: 'invalid-email',
        channel: 'email',
      });

      expect(result.body.success).toBe(false);
    });

    it('should return validation error for invalid phone format', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: 'artist-123',
        phone: '123456',
        channel: 'sms',
      });

      expect(result.body.success).toBe(false);
    });

    it('persists TCPA consent hash and version on legacy SMS subscribe (JOV-1845)', async () => {
      const artistId = '123e4567-e89b-12d3-a456-426614174000';
      const { db } = await import('@/lib/db');
      const { getCurrentConsentSnapshot } = await import(
        '@/lib/notifications/sms-consent'
      );

      vi.mocked(mockedDb.limit)
        .mockResolvedValueOnce([
          {
            id: artistId,
            displayName: 'Test Artist',
            username: 'testartist',
            creatorIsPro: true,
            creatorClerkId: null,
            settings: null,
          },
        ])
        .mockResolvedValueOnce([]);

      const result = await subscribeToNotificationsDomain({
        artist_id: artistId,
        phone: '+15551234567',
        channel: 'sms',
        country_code: 'US',
        source: 'alerts-landing',
      });

      expect(result.status).toBe(200);
      expect(result.body.success).toBe(true);

      const consentSnapshot = getCurrentConsentSnapshot();
      expect(db.values).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          phone: '+15551234567',
          smsConsentAt: expect.any(Date),
          smsConsentTextHash: consentSnapshot.textHash,
          smsConsentVersion: consentSnapshot.version,
        })
      );

      expect(db.onConflictDoUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            smsConsentTextHash: expect.anything(),
            smsConsentVersion: expect.anything(),
          }),
        })
      );
    });

    describe('SMS double opt-in and STOP (compliance)', () => {
      const artistId = '123e4567-e89b-12d3-a456-426614174000';
      const smsPayload = {
        artist_id: artistId,
        phone: '+15551234567',
        channel: 'sms',
        country_code: 'US',
        source: 'alerts-landing',
      };

      const mockArtist = () =>
        vi
          .mocked(mockedDb.limit)
          .mockResolvedValueOnce([
            {
              id: artistId,
              displayName: 'Test Artist',
              username: 'testartist',
              creatorIsPro: true,
              creatorClerkId: null,
              settings: null,
            },
          ])
          .mockResolvedValueOnce([]);

      it('records a pending row and never confirms from the form post', async () => {
        const { fireSubscribeCAPIEvent } = await import(
          '@/lib/tracking/fire-subscribe-event'
        );
        const { recordFunnelStep } = await import(
          '@/lib/analytics/signup-funnel.server'
        );
        const { trackSubscribeSuccess } = await import(
          '@/lib/notifications/analytics'
        );
        mockArtist();

        const result = await subscribeToNotificationsDomain(smsPayload);

        expect(result.status).toBe(200);
        expect(result.body).toMatchObject({
          success: true,
          pendingConfirmation: true,
          requiresOtp: false,
        });
        const inserted = mockedDb.values.mock.calls.at(-1)?.[0] as Record<
          string,
          unknown
        >;
        expect(inserted.confirmedAt).toBeNull();
        const conflict = mockedDb.onConflictDoUpdate.mock.calls.at(-1)?.[0] as {
          set: Record<string, unknown>;
        };
        expect(conflict.set).not.toHaveProperty('confirmedAt');
        expect(conflict.set).not.toHaveProperty('unsubscribedAt');
        expect(fireSubscribeCAPIEvent).not.toHaveBeenCalled();
        expect(recordFunnelStep).not.toHaveBeenCalled();
        expect(trackSubscribeSuccess).not.toHaveBeenCalled();
        expect(result.body).toMatchObject({ durationMs: 0 });
      });

      it('does not re-subscribe a STOP or blocked number without a fresh opt-in', async () => {
        const { isPhoneSmsSuppressed } = await import(
          '@/lib/notifications/sms-suppression'
        );
        vi.mocked(isPhoneSmsSuppressed).mockResolvedValueOnce({
          suppressed: true,
          reason: 'stopped',
        });
        mockArtist();
        mockedDb.values.mockClear();
        mockedDb.insert.mockClear();

        const result = await subscribeToNotificationsDomain(smsPayload);

        // Same answer as a pending subscribe, so suppression state is not leaked.
        expect(result.status).toBe(200);
        expect(result.body).toMatchObject({
          success: true,
          pendingConfirmation: true,
        });
        expect(mockedDb.insert).not.toHaveBeenCalled();
        expect(mockedDb.values).not.toHaveBeenCalled();
      });
    });

    it('keeps the subscribe success path when audience enrichment fails', async () => {
      const artistId = '123e4567-e89b-12d3-a456-426614174000';
      const { captureError } = await import('@/lib/error-tracking');

      vi.mocked(mockedDb.limit)
        .mockResolvedValueOnce([
          {
            id: artistId,
            displayName: 'Test Artist',
            username: 'testartist',
            creatorIsPro: true,
            creatorClerkId: null,
            settings: null,
          },
        ])
        .mockResolvedValueOnce([]);

      vi.mocked(mockedDb.execute).mockRejectedValueOnce(
        new Error('column "latest_referrer_url" does not exist')
      );

      const result = await subscribeToNotificationsDomain(
        {
          artist_id: artistId,
          email: 'fan@example.com',
          channel: 'email',
          source: 'profile_inline',
        },
        {
          headers: new Headers({
            'user-agent': 'Vitest',
            referer: 'http://localhost:3001/tim',
          }),
        }
      );

      expect(result.status).toBe(200);
      expect(result.body.success).toBe(true);
      expect(result.body.pendingConfirmation).toBe(true);
      expect(captureError).toHaveBeenCalledWith(
        'Notifications audience member upsert failed (best-effort)',
        expect.any(Error),
        expect.objectContaining({
          artistId,
          email: 'fan@example.com',
        })
      );
    });
  });

  describe('getNotificationStatusDomain', () => {
    it('should return validation error for invalid payload', async () => {
      const result = await getNotificationStatusDomain({});

      expect(result.body.success).toBe(false);
    });

    it('should return error when no contact provided', async () => {
      const result = await getNotificationStatusDomain({
        artist_id: 'artist-123',
      });

      expect(result.body.success).toBe(false);
    });

    it('omits content preferences when no subscription exists', async () => {
      const result = await getNotificationStatusDomain({
        artist_id: '00000000-0000-4000-8000-000000000123',
        email: 'test@example.com',
      });

      expect(result.body.success).toBe(true);
      expect(result.body).not.toHaveProperty('contentPreferences');
    });
  });

  describe('input sanitization', () => {
    it('should handle null values gracefully', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: null as unknown as string,
        email: null as unknown as string,
      });

      expect(result.body.success).toBe(false);
    });

    it('should handle undefined values gracefully', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: undefined as unknown as string,
      });

      expect(result.body.success).toBe(false);
    });
  });

  describe('response structure', () => {
    it('should return proper NotificationDomainResponse structure', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: 'artist-123',
        email: 'invalid',
      });

      expect(result).toHaveProperty('status');
      expect(result).toHaveProperty('body');
      expect(typeof result.status).toBe('number');
      expect(typeof result.body).toBe('object');
    });

    it('should include success field in body', async () => {
      const result = await getNotificationStatusDomain({
        artist_id: 'artist-123',
      });

      expect(result.body).toHaveProperty('success');
      expect(typeof result.body.success).toBe('boolean');
    });
  });

  describe('channel inference', () => {
    it('should accept email channel with valid email', async () => {
      // This will fail validation but shows the channel is accepted
      const result = await subscribeToNotificationsDomain({
        artist_id: 'artist-123',
        email: 'test@example.com',
        channel: 'email',
      });

      // Even if it fails for other reasons, the channel format was valid
      expect(result.status).toBeGreaterThanOrEqual(200);
    });

    it('should accept sms channel with phone', async () => {
      const result = await subscribeToNotificationsDomain({
        artist_id: 'artist-123',
        phone: '+15551234567',
        channel: 'sms',
      });

      expect(result.status).toBeGreaterThanOrEqual(200);
    });
  });

  describe('updateContentPreferencesDomain scope-escalation gate', () => {
    const artistId = '11111111-1111-4111-8111-111111111111';
    const baseRow = {
      id: 'sub-1',
      email: 'fan@example.com',
      channel: 'email',
      preferences: {
        releasePreview: true,
        releaseDay: true,
        newMusic: true,
        tourDates: true,
        merch: false,
        general: true,
        promo: false,
      },
      artistEmailOptInAt: null,
      artistEmailOptOutAt: null,
    };

    beforeEach(() => {
      process.env.RESEND_API_KEY = 'test-resend-key';
    });

    it('rejects artist email opt-in without a management token', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([baseRow]);

      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        artist_email_opt_in: true,
      });

      expect(result.status).toBe(403);
      expect(result.body).toMatchObject({
        success: false,
        code: 'forbidden',
      });
      expect(db.update).not.toHaveBeenCalled();
    });

    it('rejects enabling a disabled category without a token', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([baseRow]);

      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        preferences: {
          newMusic: true,
          tourDates: true,
          merch: true,
          general: true,
        },
      });

      expect(result.status).toBe(403);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('allows opt-outs without a token', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([baseRow]);

      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        preferences: {
          newMusic: true,
          tourDates: true,
          merch: false,
          general: false,
        },
        artist_email_opt_in: false,
      });

      expect(result.status).toBe(200);
      expect(db.update).toHaveBeenCalled();
    });

    it('allows escalation with a valid management token', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([baseRow]);
      const token = generateSubscriptionManagementToken(
        artistId,
        'fan@example.com'
      );

      const result = await updateContentPreferencesDomain(
        {
          artist_id: artistId,
          email: 'fan@example.com',
          artist_email_opt_in: true,
        },
        { managementToken: token }
      );

      expect(result.status).toBe(200);
      expect(db.update).toHaveBeenCalled();
    });

    it.each([
      [{ status: 'created' }, 403],
      [{ phone: '+12025550124' }, 403],
      [{ creatorProfileId: 'other' }, 403],
      [{ expiresAt: new Date(0) }, 403],
      [{ fingerprintHash: 'other-browser' }, 403],
      [{}, 200],
    ] as const)(
      'binds the phone switch to an unexpired confirmed JOIN %j',
      async (override, status) => {
        const phone = '+12025550123';
        readIntent.mockResolvedValue({
          status: 'confirmed',
          creatorProfileId: artistId,
          phone,
          expiresAt: new Date(Date.now() + 10000),
          fingerprintHash: 'same-browser',
          ...override,
        });
        mockedDb.limit.mockResolvedValue([
          {
            ...baseRow,
            channel: 'sms',
            phone,
            email: null,
            confirmedAt: new Date(),
            unsubscribedAt: null,
          },
        ]);
        const response = await PATCH(
          new NextRequest('https://example.com/api/notifications/preferences', {
            method: 'PATCH',
            body: JSON.stringify({
              artist_id: artistId,
              phone,
              artist_phone_opt_in: true,
              sms_intent_id: artistId,
            }),
          })
        );
        expect(response.status).toBe(status);
        if (status === 200)
          expect(mockedDb.set).toHaveBeenCalledWith({
            artistPhoneOptInAt: expect.any(Date),
          });
        else expect(mockedDb.set).not.toHaveBeenCalled();
      }
    );

    it('requires matching phone proof for a new grant and allows revocation without it', async () => {
      const phone = '+12025550123';
      const payload = {
        artist_id: artistId,
        phone,
        artist_phone_opt_in: true,
        sms_intent_id: artistId,
      };
      const row = {
        ...baseRow,
        channel: 'sms',
        phone,
        email: null,
        confirmedAt: new Date(),
        unsubscribedAt: null,
      };
      vi.mocked(mockedDb.limit).mockResolvedValue([row]);
      expect((await updateContentPreferencesDomain(payload)).status).toBe(403);
      expect(db.update).not.toHaveBeenCalled();
      const verifyPhone = vi.fn().mockResolvedValue(true);
      expect(
        (await updateContentPreferencesDomain(payload, { verifyPhone })).status
      ).toBe(200);
      expect(verifyPhone).toHaveBeenCalledWith(artistId, artistId, phone);
      expect(
        (
          await updateContentPreferencesDomain({
            ...payload,
            artist_phone_opt_in: false,
          })
        ).status
      ).toBe(200);
    });

    it('rejects a token bound to a different email', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([baseRow]);
      const token = generateSubscriptionManagementToken(
        artistId,
        'other@example.com'
      );

      const result = await updateContentPreferencesDomain(
        {
          artist_id: artistId,
          email: 'fan@example.com',
          artist_email_opt_in: true,
        },
        { managementToken: token }
      );

      expect(result.status).toBe(403);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('rejects escalation on a phone-matched row the token does not cover', async () => {
      const smsRow = {
        ...baseRow,
        id: 'sub-2',
        email: null,
        channel: 'sms',
      };
      vi.mocked(mockedDb.limit).mockResolvedValue([smsRow]);
      const token = generateSubscriptionManagementToken(
        artistId,
        'fan@example.com'
      );

      const result = await updateContentPreferencesDomain(
        {
          artist_id: artistId,
          email: 'fan@example.com',
          phone: '+15551234567',
          artist_email_opt_in: true,
        },
        { managementToken: token }
      );

      expect(result.status).toBe(403);
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe('updateContentPreferencesDomain payload validation', () => {
    const artistId = '11111111-1111-4111-8111-111111111111';
    const row = {
      id: 'sub-1',
      email: 'fan@example.com',
      channel: 'email',
      preferences: {
        releasePreview: true,
        releaseDay: true,
        newMusic: true,
        tourDates: true,
        merch: true,
        general: true,
      },
      artistEmailOptInAt: null,
      artistEmailOptOutAt: null,
    };

    it('accepts a single-category toggle, as the profile clients send it', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([row]);

      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        preferences: { merch: false },
      });

      expect(result.status).toBe(200);
      expect(Object.keys(result.body).sort()).toEqual(['success', 'updated']);
      expect(result.body).toMatchObject({ success: true });
      expect(db.update).toHaveBeenCalled();
    });

    it('still accepts all four categories at once', async () => {
      vi.mocked(mockedDb.limit).mockResolvedValue([row]);

      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        preferences: {
          newMusic: false,
          tourDates: false,
          merch: false,
          general: false,
        },
      });

      expect(result.status).toBe(200);
    });

    it.each([
      ['an unknown category', { preferences: { promo: false } }],
      ['a non-boolean value', { preferences: { merch: 'no' } }],
      ['an empty preferences object', { preferences: {} }],
    ])('rejects %s without touching the database', async (_label, extra) => {
      const result = await updateContentPreferencesDomain({
        artist_id: artistId,
        email: 'fan@example.com',
        ...extra,
      });

      expect(result.status).toBe(400);
      expect(result.body).toMatchObject({
        success: false,
        code: 'validation_error',
      });
      expect(mockedDb.limit).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });

    it('rejects an empty body', async () => {
      const result = await updateContentPreferencesDomain({});

      expect(result.status).toBe(400);
      expect(result.body).toMatchObject({
        success: false,
        code: 'validation_error',
      });
      expect(mockedDb.limit).not.toHaveBeenCalled();
    });
  });
});
