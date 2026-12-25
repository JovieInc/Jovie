import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getAlbum: vi.fn(),
  upsertRecording: vi.fn(),
  upsertReleaseTrack: vi.fn(),
  upsertProviderLink: vi.fn(),
  slug: vi.fn(),
  trackCount: vi.fn(),
  recordingByIsrc: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  getAlbum: h.getAlbum,
}));
vi.mock('./queries', () => ({
  upsertRecording: h.upsertRecording,
  upsertReleaseTrack: h.upsertReleaseTrack,
  upsertProviderLink: h.upsertProviderLink,
}));
vi.mock('./slug', () => ({ generateUniqueSlug: h.slug }));

import { importAppleAlbumTracks } from './apple-music-tracks';

const dbConn = {
  select: () => ({
    from: () => ({
      where: () =>
        Object.assign(Promise.resolve([{ tracks: h.trackCount() }]), {
          limit: async () => h.recordingByIsrc(),
        }),
    }),
  }),
} as never;

const song = (overrides: Record<string, unknown> = {}) => ({
  id: '1288344291',
  type: 'songs',
  attributes: {
    name: "Don't Let Go",
    artistName: 'Tim White & ONE&TWO',
    isrc: 'QZ5FN1740492',
    durationInMillis: 229_500,
    trackNumber: 1,
    discNumber: 1,
    url: 'https://music.apple.com/us/album/dont-let-go/1288342460?i=1288344291',
    ...overrides,
  },
});

describe('importAppleAlbumTracks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.trackCount.mockReturnValue(0);
    h.recordingByIsrc.mockReturnValue([]);
    h.slug.mockResolvedValue('dont-let-go');
    h.upsertRecording.mockResolvedValue({ id: 'rec-new', slug: 'dont-let-go' });
    h.upsertReleaseTrack.mockResolvedValue({ id: 'rt-1' });
    h.getAlbum.mockResolvedValue({
      id: '1288342460',
      relationships: { tracks: { data: [song()] } },
    });
  });

  it("adds Apple's songs with their ISRC so discovery can search them (Don't Let Go)", async () => {
    await expect(
      importAppleAlbumTracks(dbConn, 'profile-1', 'release-1', '1288342460')
    ).resolves.toBe(1);
    expect(h.upsertRecording).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: 'profile-1',
        title: "Don't Let Go",
        isrc: 'QZ5FN1740492',
        durationMs: 229_500,
        metadata: { appleMusicSongId: '1288344291' },
      })
    );
    expect(h.upsertReleaseTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseId: 'release-1',
        recordingId: 'rec-new',
        slug: 'dont-let-go',
        trackNumber: 1,
        discNumber: 1,
      })
    );
    expect(h.upsertProviderLink).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseTrackId: 'rt-1',
        providerId: 'apple_music',
        metadata: { providerExternalId: '1288344291', isrc: 'QZ5FN1740492' },
      })
    );
  });

  it('reuses the recording that already holds the ISRC without rewriting it', async () => {
    h.recordingByIsrc.mockReturnValue([
      { id: 'rec-old', slug: 'take-me-over' },
    ]);
    await importAppleAlbumTracks(dbConn, 'profile-1', 'release-1', 'album');
    expect(h.upsertRecording).not.toHaveBeenCalled();
    expect(h.slug).not.toHaveBeenCalled();
    expect(h.upsertReleaseTrack).toHaveBeenCalledWith(
      expect.objectContaining({ recordingId: 'rec-old', slug: 'take-me-over' })
    );
  });

  it('leaves a release that already has tracks alone', async () => {
    h.trackCount.mockReturnValue(2);
    await expect(
      importAppleAlbumTracks(dbConn, 'profile-1', 'release-1', 'album')
    ).resolves.toBe(0);
    expect(h.getAlbum).not.toHaveBeenCalled();
  });

  it('stores no ISRC when Apple sends a malformed one, and numbers by position', async () => {
    h.getAlbum.mockResolvedValue({
      id: 'album',
      relationships: {
        tracks: {
          data: [
            song({ isrc: 'not-an-isrc', trackNumber: undefined }),
            { id: 'video', type: 'music-videos', attributes: { name: 'Clip' } },
          ],
        },
      },
    });
    await expect(
      importAppleAlbumTracks(dbConn, 'profile-1', 'release-1', 'album')
    ).resolves.toBe(1);
    expect(h.upsertRecording).toHaveBeenCalledWith(
      expect.objectContaining({ isrc: null })
    );
    expect(h.upsertReleaseTrack).toHaveBeenCalledWith(
      expect.objectContaining({ trackNumber: 1 })
    );
  });

  it('adds nothing when Apple returns no album', async () => {
    h.getAlbum.mockResolvedValue(null);
    await expect(
      importAppleAlbumTracks(dbConn, 'profile-1', 'release-1', 'album')
    ).resolves.toBe(0);
    expect(h.upsertReleaseTrack).not.toHaveBeenCalled();
  });
});
