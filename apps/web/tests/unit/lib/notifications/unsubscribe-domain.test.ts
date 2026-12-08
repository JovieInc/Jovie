import { beforeEach, describe, expect, it, vi } from 'vitest';
import './domain-fixtures';
import { db } from '@/lib/db';
import { syncAudienceAlertState } from '@/lib/notifications/audience-alert-state';
import { unsubscribeFromNotificationsDomain } from '@/lib/notifications/domain';
import { generateSubscriptionManagementToken } from '@/lib/notifications/management-token';

describe('unsubscribeFromNotificationsDomain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const artistId = '123e4567-e89b-12d3-a456-426614174000';
  const email = 'fan@example.com';

  beforeEach(() => {
    process.env.RESEND_API_KEY = 'test-resend-key';
  });

  it('returns an error when no contact identifier is provided', async () => {
    const result = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
    });

    expect(result.body.success).toBe(false);
    expect(db.delete).not.toHaveBeenCalled();
    expect(syncAudienceAlertState).not.toHaveBeenCalled();
  });

  it('rejects an email-only request without proof of mailbox control', async () => {
    const result = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'email',
      email,
    });

    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({
      success: false,
      code: 'forbidden',
    });
    expect(db.delete).not.toHaveBeenCalled();
    expect(syncAudienceAlertState).not.toHaveBeenCalled();
  });

  it('rejects a phone-only browser request before sensitive effects', async () => {
    const result = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'sms',
      phone: '+15551234567',
    });

    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({
      success: false,
      code: 'forbidden',
    });
    expect(db.delete).not.toHaveBeenCalled();
    expect(syncAudienceAlertState).not.toHaveBeenCalled();
  });

  it('rejects a contact that does not match the requested channel', async () => {
    const result = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'email',
      phone: '+15551234567',
    });

    expect(result.status).toBe(400);
    expect(db.delete).not.toHaveBeenCalled();
    expect(syncAudienceAlertState).not.toHaveBeenCalled();
  });

  it('rejects a token bound to another artist or contact', async () => {
    const wrongArtistToken = generateSubscriptionManagementToken(
      '00000000-0000-4000-8000-000000000000',
      email
    );
    const wrongContactToken = generateSubscriptionManagementToken(
      artistId,
      'other@example.com'
    );

    const wrongArtist = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'email',
      email,
      token: wrongArtistToken,
    });
    const wrongContact = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'email',
      email,
      token: wrongContactToken,
    });

    expect(wrongArtist.status).toBe(403);
    expect(wrongContact.status).toBe(403);
    expect(db.delete).not.toHaveBeenCalled();
    expect(syncAudienceAlertState).not.toHaveBeenCalled();
  });

  it('deletes with a valid artist-and-email management token', async () => {
    const token = generateSubscriptionManagementToken(artistId, email);
    expect(token).not.toBeNull();

    const result = await unsubscribeFromNotificationsDomain({
      artist_id: artistId,
      channel: 'email',
      email,
      token,
    });

    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      success: true,
      removed: 1,
      message: 'Unsubscription request processed',
    });
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(syncAudienceAlertState).toHaveBeenCalledWith(artistId, {
      email,
      phone: null,
    });
  });
});
