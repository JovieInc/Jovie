import { expect, it, vi } from 'vitest';
import { discoverAlbums } from './discover-albums';
import type { ReleaseWithProviders } from './queries';

const mocks = vi.hoisted(() => ({
  publish: vi.fn(),
  insert: vi.fn(),
  conflict: vi.fn(),
  release: vi.fn(),
  recording: vi.fn(),
}));

vi.mock('./edition', () => ({ discoverEdition: vi.fn() }));
vi.mock('./queries', () => ({ upsertProviderLink: mocks.publish }));
vi.mock('@/lib/db', () => ({
  db: { insert: () => ({ values: mocks.insert }) },
}));
vi.mock('@/lib/db/schema/content', () => ({ providerLinks: {} }));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzRecordingUrlRels: mocks.recording,
  lookupMusicBrainzReleaseByBarcode: mocks.release,
}));

it('adds only exact album links, keeping pasted links and track owners separate', async () => {
  const album = {
    id: 'release',
    upc: '123456789012',
    title: 'Record',
    totalTracks: 2,
    artistNames: ['Artist'],
  } as ReleaseWithProviders;
  const track = {
    id: 'position',
    title: 'Song',
    isrc: 'USABC1234567',
    creatorProfileId: 'artist',
    lyricsTarget: { kind: 'recording' as const, recordingId: 'recording' },
  };
  const rel = (resource: string) => ({
    type: 'free streaming',
    url: { resource },
  });
  mocks.release.mockResolvedValue({
    barcode: album.upc,
    title: album.title,
    artist: 'Artist',
    relations: [
      rel('https://artist.bandcamp.com/album/record'),
      rel('https://tidal.com/album/42'),
      rel('https://soundcloud.com/artist/song'),
    ],
  });
  mocks.recording.mockResolvedValue([
    rel('https://soundcloud.com/artist/song'),
  ]);
  mocks.insert.mockReturnValue({ onConflictDoNothing: mocks.conflict });
  await discoverAlbums(album, [track], ['tidal'], 'us', [track]);
  expect(mocks.publish).toHaveBeenCalledTimes(1);
  expect(mocks.publish).toHaveBeenCalledWith(
    expect.objectContaining({
      releaseId: 'release',
      providerId: 'bandcamp',
    })
  );
  expect(mocks.insert).toHaveBeenCalledWith([
    expect.objectContaining({
      releaseTrackId: 'position',
      providerId: 'soundcloud',
    }),
  ]);
  expect(mocks.conflict).toHaveBeenCalledOnce();
});
