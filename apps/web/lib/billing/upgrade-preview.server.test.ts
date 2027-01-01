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

vi.mock('@/lib/error-tracking', () => ({ captureWarning: vi.fn() }));
it('leaves out the picture when the catalog cannot be read', async () => {
  reads.fresh.mockRejectedValueOnce(new Error('unavailable'));
  expect(
    await loadUpgradePreview({ id: 'artist', username: 'artist' })
  ).toBeNull();
});
it('keeps the soonest countdown even for a long schedule', async () => {
  reads.fresh.mockResolvedValueOnce(
    Array.from({ length: 8 }, (_, i) => ({
      slug: 'song-' + i,
      releaseDate: new Date(Date.now() + (8 - i) * 86400000).toISOString(),
    }))
  );
  const preview = await loadUpgradePreview({
    id: 'artist',
    username: 'artist',
  });
  expect(preview?.releases).toHaveLength(6);
  expect(preview?.releases.at(-1)?.slug).toBe('song-7');
});
