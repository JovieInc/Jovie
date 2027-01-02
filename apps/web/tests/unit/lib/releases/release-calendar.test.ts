import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLibraryReleaseAssets,
  formatLibraryReleaseDate,
} from '@/app/app/(shell)/library/library-data';
import { formatReleaseMeta } from '@/features/profile/templates/profile-desktop-format';
import type { ReleaseWithProviders } from '@/lib/discography/queries';
import { buildProviderLabels } from '@/lib/discography/view-models';
import { dropDateMeta } from '@/lib/format-drop-date';
import { mapReleaseToViewModel } from '@/lib/releases/release-view-models';

const day = '2036-12-01T00:00:00.000Z';
const song: ReleaseWithProviders = {
  id: 'song',
  creatorProfileId: 'artist',
  title: 'Future Glow',
  slug: 'future-glow',
  releaseType: 'single',
  releaseDate: new Date(day),
  status: 'released',
  revealDate: null,
  deletedAt: null,
  label: null,
  upc: null,
  totalTracks: 1,
  isExplicit: false,
  genres: null,
  targetPlaylists: null,
  copyrightLine: null,
  distributor: null,
  artworkUrl: null,
  spotifyPopularity: null,
  sourceType: 'manual',
  metadata: null,
  generatedPitches: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  providerLinks: [],
};

function work(status = song.status, metadata = song.metadata) {
  const model = mapReleaseToViewModel(
    { ...song, status, metadata },
    buildProviderLabels(),
    'artist',
    'example'
  );
  return buildLibraryReleaseAssets([model])[0];
}

describe('release calendar', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it('keeps Future Glow scheduled and shows Dec 1 in Work and Releases', () => {
    vi.useFakeTimers({ now: new Date('2036-09-01') });
    expect.soft(work().status).toBe('scheduled');
    expect(dropDateMeta(day).label).toBe('Launches Dec 1');
    expect(formatLibraryReleaseDate(work().releaseDate)).toBe('Dec 1');
  });
  it.each([
    ['2036-11-30T23:59:59Z', 'Tomorrow', 'scheduled'],
    ['2036-12-01T00:00:00Z', 'Today', 'released'],
    ['2036-11-30T23:59:59-08:00', 'Today', 'released'],
    ['2036-12-01T00:00:01-08:00', 'Today', 'released'],
    ['2036-12-01T23:59:59Z', 'Today', 'released'],
    ['2036-12-02T00:00:01Z', 'Yesterday', 'released'],
  ])('uses the same UTC day at %s', (now, label, status) => {
    vi.useFakeTimers({ now: new Date(now) });
    expect(dropDateMeta(day).label).toBe(label);
    const utc = { releaseTimeZone: 'UTC' };
    expect(work('released', utc).status).toBe(status);
    expect(work('scheduled', utc).status).toBe(status);
    expect(work('draft', utc).status).toBe('draft');
  });
  it.each([
    ['2036-12-01T00:00:00Z', 'scheduled'],
    ['2036-12-01T04:59:59Z', 'scheduled'],
    ['2036-12-01T05:00:00Z', 'released'],
  ])('defaults Work to New York midnight at %s', (now, status) => {
    vi.useFakeTimers({ now: new Date(now) });
    expect(work().status).toBe(status);
    expect(work('scheduled').status).toBe(status);
    expect(work('draft').status).toBe('draft');
    expect(formatLibraryReleaseDate(work().releaseDate)).toBe('Dec 1');
  });
  it('keeps Jan 1 on the same profile shelf year for ISO and calendar dates', () => {
    for (const date of ['2037-01-01', '2037-01-01T00:00:00Z'])
      expect(formatReleaseMeta('single', date)).toBe('Single • 2037');
  });
});
