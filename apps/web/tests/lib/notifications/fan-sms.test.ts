import { describe, expect, it, vi } from 'vitest';
import '@/tests/unit/lib/notifications/domain-fixtures';
import { db } from '@/lib/db';
import { subscribeToNotificationsDomain } from '@/lib/notifications/domain';
import { isFanSmsAvailable } from '@/lib/notifications/fan-sms.server';

describe('fan SMS sign-up', () => {
  it.each([
    [false, 'US'],
    [true, 'US'],
    [true, 'CA'],
    [true, 'GB'],
  ] as const)(
    'rejects unsupported joins before any insert: pro=%s country=%s',
    async (pro, country) => {
      const actual = await vi.importActual<
        typeof import('@/lib/notifications/fan-sms.server')
      >('@/lib/notifications/fan-sms.server');
      vi.mocked(isFanSmsAvailable).mockImplementation(actual.isFanSmsAvailable);
      const id = '123e4567-e89b-12d3-a456-426614174000';
      const store = db as unknown as {
        limit: ReturnType<typeof vi.fn>;
        insert: ReturnType<typeof vi.fn>;
      };
      store.limit.mockResolvedValueOnce([
        { id, username: 'testartist', creatorIsPro: pro },
      ]);
      const result = await subscribeToNotificationsDomain({
        artist_id: id,
        channel: 'sms',
        phone: `+1${'2025550100'}`,
        country_code: country,
        source: 'alerts-landing',
      });
      expect(result.status).toBe(400);
      expect(store.insert).not.toHaveBeenCalled();
    }
  );
});
