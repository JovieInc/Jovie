import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { publishSong } from '@/lib/domain/publish-song';

const { owner, tx, invalidate } = vi.hoisted(() => ({
  owner: vi.fn(),
  invalidate: vi.fn(),
  tx: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    returning: vi.fn(),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn(),
  },
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (run: (db: typeof tx, id: string) => unknown) =>
    run(tx, 'user'),
}));
vi.mock('@/lib/db/queries/shared', () => ({ getAuthenticatedProfile: owner }));
vi.mock('@/lib/cache/releases', () => ({
  invalidateReleaseCaches: invalidate,
}));

const input = {
  profileId: 'a817ceec-973a-4c67-b80b-954661bc39e3',
  id: 'a4478e5d-c1e9-4ec1-8715-dddeeaa912da',
  date: '2036-12-01',
  zone: 'America/Los_Angeles',
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2036-12-01T07:59Z') });
  owner.mockResolvedValue({ usernameNormalized: 'ivo' });
  tx.where.mockResolvedValueOnce([{ isPublic: true }]).mockReturnValue(tx);
  tx.returning.mockResolvedValue([{ slug: 'half-light' }]);
});
afterEach(() => {
  vi.useRealTimers();
  tx.where.mockReset();
  vi.clearAllMocks();
});

it('approves the saved song and exposes the canonical path only after publishing', async () => {
  await expect(publishSong(input)).resolves.toBe('/ivo/half-light');
  expect(owner).toHaveBeenCalledWith(tx, input.profileId, 'user');
  expect(tx.set).toHaveBeenCalledWith(
    expect.objectContaining({
      status: 'scheduled',
      releaseDate: new Date(input.date),
    })
  );
  expect(tx.values).toHaveBeenCalledWith({
    creatorProfileId: input.profileId,
    assetId: input.id,
    itemKind: 'release',
    approvalStatus: 'approved',
    profileVisibility: 'visible',
  });
  expect(invalidate).toHaveBeenCalledWith('user', input.profileId);
});

it('rejects an unauthorized artist before writing', async () => {
  owner.mockResolvedValue(null);
  await expect(publishSong(input)).rejects.toThrow('Unauthorized');
  expect(tx.update).not.toHaveBeenCalled();
});

it('rejects a date that has already started in the artist zone', async () => {
  vi.setSystemTime(new Date('2036-12-01T08:00Z'));
  await expect(publishSong(input)).rejects.toThrow('future date');
  expect(tx.update).not.toHaveBeenCalled();
});

it('does not approve a draft that failed the guarded update', async () => {
  tx.returning.mockResolvedValue([]);
  await expect(publishSong(input)).rejects.toThrow('draft or cover');
  expect(tx.insert).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
});
