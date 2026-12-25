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

import { db } from '@/lib/db';
import { updateContentPreferencesDomain } from '@/lib/notifications/domain';

const mockedDb = db as unknown as {
  limit: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};
const artistId = '11111111-1111-4111-8111-111111111111';
const baseRow = { id: 'sub-1', preferences: null };
beforeEach(() => {
  vi.clearAllMocks();
});
describe('number sharing', () => {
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
});
