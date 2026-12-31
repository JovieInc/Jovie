import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  incrementDailyProfileViews,
  isMissingDailyProfileViewsTableError,
} from '@/lib/analytics/daily-profile-views';

vi.mock('@/lib/db/schema/analytics', () => ({
  dailyProfileViews: {
    creatorProfileId: 'creator_profile_id',
    viewDate: 'view_date',
    viewCount: 'view_count',
    id: 'id',
  },
}));

describe('daily-profile-views analytics helper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects missing daily_profile_views table errors', () => {
    expect(
      isMissingDailyProfileViewsTableError({
        code: '42P01',
        message: 'missing',
      })
    ).toBe(true);
    expect(
      isMissingDailyProfileViewsTableError({ cause: { code: '42P01' } })
    ).toBe(true);
    expect(
      isMissingDailyProfileViewsTableError(new Error('other failure'))
    ).toBe(false);
  });

  it('upserts daily_profile_views with onConflictDoUpdate', async () => {
    const onConflictDoUpdateMock = vi.fn().mockResolvedValue(undefined);
    const valuesMock = vi.fn().mockReturnValue({
      onConflictDoUpdate: onConflictDoUpdateMock,
    });
    const insertMock = vi.fn().mockReturnValue({
      values: valuesMock,
    });

    await incrementDailyProfileViews(
      { insert: insertMock } as never,
      'profile_123',
      '2026-06-26',
      new Date('2026-06-26T12:00:00.000Z')
    );

    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: 'profile_123',
        viewDate: '2026-06-26',
        viewCount: 1,
      })
    );
    expect(onConflictDoUpdateMock).toHaveBeenCalled();
  });

  it.each([true, false])(
    'counts one fallback arrival when inserted=%s',
    async inserted => {
      const returning = vi.fn().mockResolvedValueOnce([]);
      const where = vi.fn().mockReturnValue({ returning });
      const update = vi.fn().mockReturnValue({ set: () => ({ where }) });
      const insert = vi.fn().mockReturnValue({
        values: () => ({
          onConflictDoUpdate: vi.fn().mockRejectedValue(new Error('42P10')),
          onConflictDoNothing: () => ({
            returning: async () => (inserted ? [{ id: 'sample' }] : []),
          }),
        }),
      });
      await incrementDailyProfileViews(
        { insert, update } as never,
        'sample',
        '2026-01-02',
        new Date('2026-01-02T00:00:00Z')
      );
      expect(update).toHaveBeenCalledTimes(inserted ? 1 : 2);
    }
  );
});
