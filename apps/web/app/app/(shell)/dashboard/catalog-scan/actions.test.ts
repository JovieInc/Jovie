import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanCatalog } from './actions';

const mocks = vi.hoisted(() => ({
  getDashboardDataEssential: vi.fn(),
  getBoundAppleMusicArtistId: vi.fn(),
  getArtistAlbums: vi.fn(),
  isAppleMusicAvailable: vi.fn(),
  browseMusicBrainzCatalog: vi.fn(),
}));

vi.mock('../actions/dashboard-data', () => mocks);
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/dsp-enrichment/apple-music-target', () => mocks);
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => mocks);
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  ...mocks,
  isMusicBrainzId: (id: string) =>
    id === 'e3603e37-6b63-44a8-88e9-be41a5728418',
}));
vi.mock('@sentry/nextjs', () => ({
  startSpan: (_options: unknown, callback: () => unknown) => callback(),
  captureException: vi.fn(),
}));

const mbid = 'e3603e37-6b63-44a8-88e9-be41a5728418';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getDashboardDataEssential.mockResolvedValue({
    selectedProfile: { id: 'artist', musicbrainzId: mbid },
  });
  mocks.getBoundAppleMusicArtistId.mockResolvedValue('12345');
  mocks.isAppleMusicAvailable.mockReturnValue(true);
  mocks.getArtistAlbums.mockResolvedValue([
    {
      id: 'album',
      attributes: { name: 'Apple release', releaseDate: '2024-02-01' },
    },
  ]);
  mocks.browseMusicBrainzCatalog.mockResolvedValue({
    complete: false,
    items: [
      {
        id: 'group',
        title: 'MusicBrainz release',
        'first-release-date': '2024',
      },
    ],
  });
});

describe('scanCatalog', () => {
  it('uses the selected artist’s provider bindings and identifies bounded results', async () => {
    await expect(scanCatalog('artist')).resolves.toEqual({
      status: 'scanned',
      appleMusic: {
        status: 'loaded',
        limited: false,
        releases: [
          { id: 'album', title: 'Apple release', releaseDate: '2024-02-01' },
        ],
      },
      musicBrainz: {
        status: 'loaded',
        limited: true,
        releases: [
          { id: 'group', title: 'MusicBrainz release', releaseDate: '2024' },
        ],
      },
    });
    expect(mocks.getArtistAlbums).toHaveBeenCalledWith(
      '12345',
      { signal: expect.any(AbortSignal) },
      25
    );
    expect(mocks.browseMusicBrainzCatalog).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'release-group',
        by: 'artist',
        mbid,
        maxPages: 1,
        pageSize: 25,
      })
    );
  });

  it('skips provider work if the active profile has changed', async () => {
    await expect(scanCatalog('other-artist')).resolves.toEqual({
      status: 'profile-changed',
    });
    expect(mocks.getBoundAppleMusicArtistId).not.toHaveBeenCalled();
    expect(mocks.browseMusicBrainzCatalog).not.toHaveBeenCalled();
  });

  it('keeps results from one provider when the other fails', async () => {
    mocks.getArtistAlbums.mockRejectedValue(new Error('Provider timed out'));

    await expect(scanCatalog('artist')).resolves.toMatchObject({
      status: 'scanned',
      appleMusic: { status: 'unavailable' },
      musicBrainz: { status: 'loaded' },
    });
  });

  it('distinguishes a missing artist binding from an empty catalog', async () => {
    mocks.getBoundAppleMusicArtistId.mockResolvedValue(null);
    mocks.browseMusicBrainzCatalog.mockResolvedValue({
      complete: true,
      items: [],
    });

    await expect(scanCatalog('artist')).resolves.toEqual({
      status: 'scanned',
      appleMusic: { status: 'disconnected' },
      musicBrainz: { status: 'loaded', releases: [], limited: false },
    });
    expect(mocks.getArtistAlbums).not.toHaveBeenCalled();
  });
});
