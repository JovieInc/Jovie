import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveTrackTag } from '@/app/app/(shell)/dashboard/releases/track-tag-actions';

const mocks = vi.hoisted(() => ({
  requireOwnedReleaseProfile: vi.fn(),
  invalidateReleaseCaches: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
}));

vi.mock('@/lib/releases/owned-profile', () => ({
  requireOwnedReleaseProfile: mocks.requireOwnedReleaseProfile,
}));
vi.mock('@/lib/cache/releases', () => ({
  invalidateReleaseCaches: mocks.invalidateReleaseCaches,
}));
vi.mock('@/lib/db', () => ({ db: { update: mocks.update } }));

const edit = {
  profileId: 'requested-profile',
  recordingId: 'recording-id',
  field: 'bpm',
  draft: '',
} as const;

describe('saveTrackTag', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireOwnedReleaseProfile.mockResolvedValue({
      profileId: 'owned-profile',
      userId: 'actor',
    });
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ returning: mocks.returning });
  });

  it('patches only the requested field using ownership resolved on the server', async () => {
    mocks.returning.mockResolvedValue([{ id: edit.recordingId }]);
    await expect(saveTrackTag(edit)).resolves.toEqual({
      value: null,
      source: 'user',
    });

    const dialect = new PgDialect();
    expect(mocks.requireOwnedReleaseProfile).toHaveBeenCalledWith(
      edit.profileId
    );
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0]?.[0]).params).toEqual([
      'owned-profile',
      edit.recordingId,
    ]);
    const patch = dialect.sqlToQuery(mocks.set.mock.calls[0]?.[0].metadata);
    expect(patch.sql).toContain(
      `"discog_recordings"."metadata"->'userTrackTags'`
    );
    expect(JSON.parse(String(patch.params[0]))).toEqual({
      bpm: { value: null, source: 'user' },
    });
    expect(mocks.invalidateReleaseCaches).toHaveBeenCalledWith(
      'actor',
      'owned-profile'
    );
  });

  it('leaves caches alone when the recording does not belong to the profile', async () => {
    mocks.returning.mockResolvedValue([]);
    await expect(saveTrackTag(edit)).rejects.toThrow('Track not found');
    expect(mocks.invalidateReleaseCaches).not.toHaveBeenCalled();
  });

  it('does not write when profile authorization fails', async () => {
    mocks.requireOwnedReleaseProfile.mockRejectedValue(
      new Error('Unauthorized')
    );
    await expect(saveTrackTag(edit)).rejects.toThrow('Unauthorized');
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
