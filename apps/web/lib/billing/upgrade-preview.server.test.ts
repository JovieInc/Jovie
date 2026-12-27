import { expect, it, vi } from 'vitest';
import { loadUpgradePreview } from './upgrade-preview.server';

const reads = vi.hoisted(() => ({
  fresh: vi.fn(),
  cached: vi.fn(async () => []),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/discography/queries', () => ({
  getReleasesForProfileLite: reads.fresh,
}));
vi.mock('@/lib/releases/public-release-loader', () => ({
  getCachedPublicReleasesForProfile: reads.cached,
}));

it('keeps pre-approval checkout out of the fan cache and reads the published release after approval', async () => {
  const artist = { id: 'test-artist', username: 'fixture-musician' };
  reads.fresh
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      { id: 'test-release', title: 'First Light', slug: 'first-light' },
    ]);
  expect((await loadUpgradePreview(artist))?.releases).toEqual([]);
  expect(reads.cached).not.toHaveBeenCalled();
  expect((await loadUpgradePreview(artist))?.releases).toMatchObject([
    { id: 'test-release', title: 'First Light' },
  ]);
  expect(reads.fresh).toHaveBeenCalledWith(artist.id);
});
