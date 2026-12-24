import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  stubRows: vi.fn(),
  trackRows: vi.fn(),
  archive: vi.fn(),
  redirect: vi.fn(),
  selects: 0,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      h.selects += 1;
      const rows = h.selects === 1 ? h.stubRows() : h.trackRows();
      const chain = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => Promise.resolve(rows),
      };
      return chain;
    },
  },
}));
vi.mock('@/lib/releases/release-lifecycle.server', () => ({
  archiveRelease: h.archive,
}));
vi.mock('./slug', () => ({ createSlugRedirect: h.redirect }));

import { archiveSpotifyStubDuplicates } from './spotify-stub-duplicates';

const ALBUM = '6iQl2Qtyr60MFdavmmTHTt';
const recordings = ['save', 'become', 'trying', 'california', 'take-me-over'];
const tracksOf = (releaseId: string, ids = recordings) =>
  ids.map(recordingId => ({ releaseId, recordingId }));

describe('archiveSpotifyStubDuplicates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.selects = 0;
    h.stubRows.mockReturnValue([]);
    h.trackRows.mockReturnValue([]);
  });

  it('archives undated, UPC-less copies of the All This Noise EP and redirects their slugs (JOV-18073)', async () => {
    h.stubRows.mockReturnValue([
      { id: 'copy-1', slug: 'all-this-noise-ep-feafae' },
      { id: 'copy-1', slug: 'all-this-noise-ep-feafae' },
      { id: 'copy-2', slug: 'all-this-noise-ep-ccfdab' },
    ]);
    h.trackRows.mockReturnValue([
      ...tracksOf('keep'),
      ...tracksOf('copy-1'),
      ...tracksOf('copy-2', ['save', 'become']),
    ]);

    await expect(
      archiveSpotifyStubDuplicates('profile-1', 'keep', ALBUM)
    ).resolves.toEqual(['copy-1', 'copy-2']);
    expect(h.archive).toHaveBeenCalledTimes(2);
    expect(h.archive).toHaveBeenCalledWith({
      releaseId: 'copy-1',
      creatorProfileId: 'profile-1',
    });
    expect(h.redirect).toHaveBeenCalledWith({
      creatorProfileId: 'profile-1',
      oldSlug: 'all-this-noise-ep-ccfdab',
      contentType: 'release',
      contentId: 'keep',
    });
  });

  it('keeps a copy that holds a recording the imported release lacks', async () => {
    h.stubRows.mockReturnValue([{ id: 'copy-1', slug: 'copy' }]);
    h.trackRows.mockReturnValue([
      ...tracksOf('keep'),
      ...tracksOf('copy-1', ['save', 'bonus-track']),
    ]);
    await expect(
      archiveSpotifyStubDuplicates('profile-1', 'keep', ALBUM)
    ).resolves.toEqual([]);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it('archives nothing when the imported release has no tracks to compare', async () => {
    h.stubRows.mockReturnValue([{ id: 'copy-1', slug: 'copy' }]);
    h.trackRows.mockReturnValue(tracksOf('copy-1'));
    await expect(
      archiveSpotifyStubDuplicates('profile-1', 'keep', ALBUM)
    ).resolves.toEqual([]);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it('does not query for an album id that is not a Spotify id', async () => {
    await expect(
      archiveSpotifyStubDuplicates('profile-1', 'keep', "x%' OR 1=1")
    ).resolves.toEqual([]);
    expect(h.selects).toBe(0);
  });

  it('does nothing when there are no stub copies', async () => {
    await expect(
      archiveSpotifyStubDuplicates('profile-1', 'keep', ALBUM)
    ).resolves.toEqual([]);
    expect(h.selects).toBe(1);
  });
});
