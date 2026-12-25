import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCreatorByUsername } from '@/app/[username]/[slug]/_lib/data';

const {
  doesColumnExistMock,
  fromMock,
  limitMock,
  selectMock,
  withRetryMock,
  whereMock,
} = vi.hoisted(() => {
  const limitMock = vi.fn();
  const whereMock = vi.fn(() => ({ limit: limitMock }));
  const fromMock = vi.fn(() => ({ where: whereMock }));
  const selectMock = vi.fn((_selection: Record<string, unknown>) => ({
    from: fromMock,
  }));

  return {
    doesColumnExistMock: vi.fn(),
    fromMock,
    limitMock,
    selectMock,
    withRetryMock: vi.fn(async (operation: () => Promise<unknown>) =>
      operation()
    ),
    whereMock,
  };
});

vi.mock('react', () => ({
  cache: (fn: unknown) => fn,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => () => fn,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: selectMock,
  },
  doesColumnExist: doesColumnExistMock,
  withRetry: withRetryMock,
}));

describe('smart-link creator schema compatibility', () => {
  beforeEach(() => {
    doesColumnExistMock.mockReset();
    selectMock.mockClear();
    fromMock.mockClear();
    whereMock.mockClear();
    limitMock.mockReset();
  });

  it('does not select is_claimed when the column is absent', async () => {
    doesColumnExistMock.mockResolvedValue(false);
    limitMock.mockRejectedValueOnce({
      cause: { code: '42703', message: 'column "is_claimed" does not exist' },
    });
    limitMock.mockResolvedValue([
      {
        id: 'creator-1',
        userId: 'user-1',
        displayName: 'Dua Lipa',
        username: 'dualipa',
        usernameNormalized: 'dualipa',
        avatarUrl: null,
        settings: {},
        isPublic: true,
      },
    ]);

    await expect(getCreatorByUsername('dualipa')).resolves.toMatchObject({
      usernameNormalized: 'dualipa',
      isClaimed: true,
    });

    const selection = selectMock.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(Object.keys(selection)).not.toContain('isClaimed');
    expect(doesColumnExistMock).toHaveBeenCalledWith(
      'creator_profiles',
      'is_claimed'
    );
  });

  it('preserves is_claimed when the column exists', async () => {
    doesColumnExistMock.mockResolvedValue(true);
    limitMock.mockResolvedValue([
      {
        id: 'creator-1',
        userId: 'user-1',
        displayName: 'Dua Lipa',
        username: 'dualipa',
        usernameNormalized: 'dualipa',
        avatarUrl: null,
        settings: {},
        isPublic: true,
        isClaimed: false,
      },
    ]);

    await expect(getCreatorByUsername('dualipa')).resolves.toMatchObject({
      usernameNormalized: 'dualipa',
      isClaimed: false,
    });

    const selection = selectMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(doesColumnExistMock).not.toHaveBeenCalled();
    expect(Object.keys(selection)).toContain('isClaimed');
  });

  it('omits each missing optional column instead of failing the query', async () => {
    doesColumnExistMock.mockImplementation(
      async (_table: string, column: string) =>
        !['musicbrainz_id', 'youtube_url'].includes(column)
    );
    limitMock.mockRejectedValueOnce({
      cause: {
        code: '42703',
        message: 'column "musicbrainz_id" does not exist',
      },
    });
    limitMock.mockResolvedValue([
      {
        id: 'creator-1',
        userId: 'user-1',
        displayName: 'Dua Lipa',
        username: 'dualipa',
        usernameNormalized: 'dualipa',
        avatarUrl: null,
        settings: {},
        isPublic: true,
        isClaimed: true,
      },
    ]);

    await expect(getCreatorByUsername('dualipa')).resolves.toMatchObject({
      usernameNormalized: 'dualipa',
      isClaimed: true,
      youtubeUrl: null,
      musicbrainzId: null,
    });

    const selection = selectMock.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(Object.keys(selection)).not.toContain('musicbrainzId');
    expect(Object.keys(selection)).not.toContain('youtubeUrl');
    expect(Object.keys(selection)).toContain('spotifyUrl');
    expect(doesColumnExistMock).toHaveBeenCalledWith(
      'creator_profiles',
      'musicbrainz_id'
    );
  });

  it.each([
    ['42703', 'column other_table.settings does not exist'],
    ['42703', 'column "settings_extra" does not exist'],
    ['42501', 'column "settings" does not exist'],
  ])('keeps the original error path for %s %s', async (code, message) => {
    limitMock.mockRejectedValueOnce({
      message:
        'Failed query: select "settings", "is_claimed" from "creator_profiles"',
      cause: { code, message },
    });
    await expect(getCreatorByUsername('dualipa')).resolves.toBeNull();
    expect(limitMock).toHaveBeenCalledTimes(1);
    expect(doesColumnExistMock).not.toHaveBeenCalled();
  });
});
