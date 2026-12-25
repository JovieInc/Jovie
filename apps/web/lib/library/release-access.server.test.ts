import { expect, it, vi } from 'vitest';
import type { LibraryAssetSharePublicView } from './asset-share';
import { privateTrackView } from './release-access.server';

const { limit, plan } = vi.hoisted(() => ({ limit: vi.fn(), plan: vi.fn() }));
vi.mock('@/lib/db', () => {
  const db = {
    select: () => db,
    from: () => db,
    innerJoin: () => db,
    where: () => db,
    limit,
  };
  return { db };
});
vi.mock('@/lib/profile/public-creator-visibility.server', () => ({}));
vi.mock('@/app/[username]/[slug]/_lib/data', () => ({ getCreatorPlan: plan }));

it.each([false, true])(
  'checks future track access even with a valid key (allowed %s)',
  async allowed => {
    limit
      .mockReset()
      .mockResolvedValueOnce([
        {
          creatorProfileId: 'creator',
          releaseDate: new Date(Date.now() + 86400000),
        },
      ])
      .mockResolvedValueOnce([
        {
          title: 'Private recording',
          previewUrl: 'https://example.com/preview',
        },
      ]);
    plan.mockResolvedValue({ canAccessFutureReleases: allowed });
    const result = await privateTrackView(
      { assetId: 'release' } as LibraryAssetSharePublicView,
      'track'
    );
    expect(plan).toHaveBeenCalledWith('creator');
    expect(limit).toHaveBeenCalledTimes(allowed ? 2 : 1);
    if (allowed) expect(result?.title).toBe('Private recording');
    else expect(result).toBeNull();
  }
);
