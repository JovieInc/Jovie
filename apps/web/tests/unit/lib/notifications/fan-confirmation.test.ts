import { expect, it, vi } from 'vitest';
import './domain-fixtures';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { db } from '@/lib/db';
import { verifySubscribeConfirmToken } from '@/lib/email/subscribe-confirm-token';
import { subscribeToNotificationsDomain } from '@/lib/notifications/domain';
import { sendNotification } from '@/lib/notifications/service';

it('sends only the confirmation link, keeping the browser receipt read-only', async () => {
  const artist = '123e4567-e89b-12d3-a456-426614174000';
  const mockedDb = db as unknown as {
    limit: ReturnType<typeof vi.fn>;
    values: ReturnType<typeof vi.fn>;
  };
  mockedDb.limit.mockResolvedValueOnce([
    {
      id: artist,
      displayName: 'Test Artist',
      username: 'testartist',
      creatorIsPro: true,
      settings: null,
    },
  ]);
  const { body } = await subscribeToNotificationsDomain({
    artist_id: artist,
    email: 'fan@example.com',
    channel: 'email',
    source: 'profile_inline',
  });
  if (!body.success || !body.confirmationReceipt)
    throw new Error('Missing status receipt');
  expect(body).toMatchObject({ pendingConfirmation: true, requiresOtp: false });
  expect(sendNotification).toHaveBeenCalledTimes(1);
  const [message] = vi.mocked(sendNotification).mock.calls[0];
  expect(message.emailRoute?.purpose).toBe('fan-subscription-verify');
  const token = message.text
    ?.split('/testartist#confirm-updates=')[1]
    ?.split('\n')[0];
  if (!token) throw new Error('Missing confirmation link');
  const key = 'a'.repeat(64);
  expect(verifySubscribeConfirmToken(token, artist, key, 'confirm')).toBe(true);
  expect(
    verifySubscribeConfirmToken(
      body.confirmationReceipt,
      artist,
      key,
      'confirm'
    )
  ).toBe(false);
  expect(
    verifySubscribeConfirmToken(body.confirmationReceipt, artist, key, 'status')
  ).toBe(true);
  for (const tag of ['a', 'v:roundrect']) {
    const links = message.html?.match(
      new RegExp('<' + tag + ' [^>]*href="[^"]*#confirm-updates=[^"]+"', 'g')
    );
    expect(links).toHaveLength(1);
    expect(links?.[0]).toContain(token);
  }
  expect(message.text).not.toMatch(/code|release day/i);
  expect(mockedDb.values.mock.calls[0][0]).not.toHaveProperty('emailOtpHash');
  expect(recordFunnelStep).toHaveBeenCalledWith(
    expect.objectContaining({ step: 'subscribed' })
  );
});
