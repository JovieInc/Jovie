import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  available: vi.fn(),
  bound: vi.fn(),
  albums: vi.fn(),
  upsertRelease: vi.fn(),
  resolveOwnership: vi.fn(),
  reserveIdentities: vi.fn(),
  bindIdentities: vi.fn(),
  upsertProviderLink: vi.fn(),
  slug: vi.fn(),
  insertValues: vi.fn(),
  library: vi.fn(),
  links: vi.fn(),
  due: vi.fn(),
  publish: vi.fn(),
  execute: vi.fn(),
  fill: vi.fn(),
  getAlbum: vi.fn(),
  upsertRecording: vi.fn(),
  upsertReleaseTrack: vi.fn(),
  selectCalls: 0,
  releaseWhere: undefined as unknown,
}));

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  isAppleMusicAvailable: h.available,
  getArtistAlbums: h.albums,
  getAlbum: h.getAlbum,
}));
vi.mock('@/lib/dsp-enrichment/apple-music-target', () => ({
  getBoundAppleMusicArtistId: h.bound,
}));
vi.mock('./queries', () => ({
  upsertRelease: h.upsertRelease,
  upsertProviderLink: h.upsertProviderLink,
  fillMissingReleaseFields: h.fill,
  upsertRecording: h.upsertRecording,
  upsertReleaseTrack: h.upsertReleaseTrack,
}));
vi.mock('@/lib/works/shared-works.server', () => ({
  resolveIngestOwnership: h.resolveOwnership,
  reserveWorkIdentities: h.reserveIdentities,
  bindWorkIdentities: h.bindIdentities,
}));
vi.mock('./slug', () => ({ generateUniqueSlug: h.slug }));
vi.mock('@/lib/library/approval-status.server', () => ({
  ensureImportedReleasePublishedByDefault: h.publish,
}));

// Library reads go through select().from().where(): first the releases,
// then their Apple provider links. The sweep adds orderBy().limit().
const selectChain = () => ({
  from: () => ({
    where: (clause: unknown) => {
      h.selectCalls += 1;
      if (h.selectCalls === 1) h.releaseWhere = clause;
      const rows = h.selectCalls === 1 ? h.library() : h.links();
      return Object.assign(Promise.resolve(rows), {
        orderBy: () => ({ limit: async () => h.due() }),
        limit: async () => [],
      });
    },
  }),
});

vi.mock('@/lib/db', () => ({
  db: {
    select: () => selectChain(),
    insert: () => ({ values: h.insertValues }),
    execute: h.execute,
  },
}));

import {
  importMissingAppleMusicReleases,
  publishUnapprovedAppleImports,
  sweepAppleMusicCatalogCompletenessForCron,
} from './apple-music-import';

function clauseText(value: unknown, seen = new Set<object>()): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  if (seen.has(value)) return '';
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map(item => clauseText(item, seen)).join(' ');
  }
  const record = value as { name?: unknown; queryChunks?: unknown };
  const name = typeof record.name === 'string' ? record.name : '';
  return `${name} ${clauseText(record.queryChunks, seen)}`;
}

const profileId = '00000000-0000-4000-8000-000000000001';
const appleAlbum = (id: string, name: string) => ({
  id,
  type: 'albums',
  attributes: {
    name,
    artistName: 'Tim White',
    releaseDate: '2015-08-14',
    trackCount: 4,
    upc: '0859712345678',
    recordLabel: 'TALUS',
    url: `https://music.apple.com/us/album/x/${id}`,
    artwork: { url: 'https://img/{w}x{h}.jpg', width: 3000, height: 3000 },
  },
});

describe('importMissingAppleMusicReleases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.selectCalls = 0;
    h.available.mockReturnValue(true);
    h.resolveOwnership.mockReset().mockResolvedValue({ kind: 'create' });
    h.bound.mockResolvedValue('859547284');
    h.slug.mockImplementation(async (_p: string, t: string) =>
      t.toLowerCase().replace(/\W+/g, '-')
    );
    h.upsertRelease.mockImplementation(async (i: { slug: string }) => ({
      id: `rel-${i.slug}`,
    }));
    h.insertValues.mockResolvedValue(undefined);
    h.library.mockReturnValue([
      {
        id: 'r1',
        title: 'Seaside Heights',
        upc: null,
        status: 'released',
        deletedAt: null,
        releaseDate: new Date('2016-01-01T00:00:00Z'),
        artworkUrl: 'https://img/seaside.jpg',
      },
    ]);
    h.links.mockReturnValue([]);
    h.getAlbum.mockResolvedValue(null);
    h.upsertRecording.mockResolvedValue({ id: 'rec-1', slug: 'song' });
    h.upsertReleaseTrack.mockResolvedValue({ id: 'rt-1' });
  });

  it('fills a stub release that matches Apple by title and publishes it', async () => {
    h.library.mockReturnValue([
      {
        id: 'stub',
        title: 'All This Noise EP',
        upc: null,
        status: 'released',
        deletedAt: null,
        releaseDate: null,
        artworkUrl: null,
      },
    ]);
    // Apple lists two editions under this name; one stub row serves both.
    h.albums.mockResolvedValue([
      appleAlbum('1031580711', 'All This Noise EP'),
      appleAlbum('1031580999', 'All This Noise EP'),
    ]);

    const result = await importMissingAppleMusicReleases(profileId);

    expect(result).toMatchObject({
      status: 'imported',
      imported: [],
      completed: ['All This Noise EP'],
    });
    expect(h.fill).toHaveBeenCalledTimes(1);
    expect(h.upsertRelease).not.toHaveBeenCalled();
    expect(h.fill).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: profileId,
        releaseId: 'stub',
        artworkUrl: 'https://img/1000x1000.jpg',
        upc: '0859712345678',
        label: 'TALUS',
        releaseDate: new Date('2015-08-14T00:00:00Z'),
      })
    );
    expect(h.upsertProviderLink).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseId: 'stub',
        providerId: 'apple_music',
        metadata: { providerExternalId: '1031580711' },
      })
    );
    expect(h.publish).toHaveBeenCalledWith({
      creatorProfileId: profileId,
      releaseId: 'stub',
    });
  });

  it("adds the album's songs to a linked release that has none (Don't Let Go, JOV-18073)", async () => {
    h.library.mockReturnValue([
      {
        id: 'dont-let-go',
        title: "Don't Let Go",
        upc: '191079761869',
        status: 'released',
        deletedAt: null,
        releaseDate: new Date('2017-10-02T00:00:00Z'),
        artworkUrl: 'https://img/dlg.jpg',
      },
    ]);
    h.albums.mockResolvedValue([
      {
        ...appleAlbum('1288342460', "Don't Let Go - Single"),
        attributes: {
          ...appleAlbum('1288342460', "Don't Let Go - Single").attributes,
          upc: '191079761869',
        },
      },
    ]);
    h.getAlbum.mockResolvedValue({
      id: '1288342460',
      relationships: {
        tracks: {
          data: [
            {
              id: '1288344291',
              type: 'songs',
              attributes: {
                name: "Don't Let Go",
                artistName: 'Tim White & ONE&TWO',
                isrc: 'QZ5FN1740492',
                url: 'https://music.apple.com/us/song/1288344291',
              },
            },
          ],
        },
      },
    });

    const result = await importMissingAppleMusicReleases(profileId);

    expect(h.getAlbum).toHaveBeenCalledWith('1288342460');
    expect(h.upsertReleaseTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseId: 'dont-let-go',
        recordingId: 'rec-1',
      })
    );
    expect(h.upsertRecording).toHaveBeenCalledWith(
      expect.objectContaining({ isrc: 'QZ5FN1740492' })
    );
    expect(result).toMatchObject({ status: 'imported', tracksAdded: 1 });
  });

  it('adds songs to a newly imported Apple release', async () => {
    h.library.mockReturnValue([]);
    h.albums.mockResolvedValue([appleAlbum('77', 'The Deep End - Single')]);
    await importMissingAppleMusicReleases(profileId);
    expect(h.getAlbum).toHaveBeenCalledWith('77');
  });

  it('leaves a complete release alone', async () => {
    h.albums.mockResolvedValue([appleAlbum('2', 'Seaside Heights - Single')]);
    await importMissingAppleMusicReleases(profileId);
    expect(h.fill).not.toHaveBeenCalled();
    expect(h.publish).not.toHaveBeenCalled();
  });

  it('treats an Apple album already linked to a release as present', async () => {
    h.library.mockReturnValue([
      {
        id: 'r9',
        title: 'Renamed',
        upc: null,
        status: 'released',
        deletedAt: null,
        releaseDate: new Date('2015-08-14T00:00:00Z'),
        artworkUrl: 'https://img/all-this-noise.jpg',
      },
    ]);
    h.links.mockReturnValue([
      {
        releaseId: 'r9',
        url: 'https://music.apple.com/us/album/all-this-noise-ep/1031580711',
      },
    ]);
    h.albums.mockResolvedValue([
      appleAlbum('1031580711', 'All This Noise - EP'),
    ]);
    const result = await importMissingAppleMusicReleases(profileId);
    expect(result.status).toBe('up_to_date');
    expect(h.upsertRelease).not.toHaveBeenCalled();
    const identities = [
      { kind: 'upc', value: '0859712345678' },
      { kind: 'apple_music_album', value: '1031580711' },
    ];
    expect(h.reserveIdentities).toHaveBeenCalledWith(expect.anything(), {
      ownerProfileId: profileId,
      identities,
    });
    expect(h.bindIdentities).toHaveBeenCalledWith(expect.anything(), {
      ownerProfileId: profileId,
      releaseId: 'r9',
      identities,
    });
  });

  it('adds Apple-only releases with an Apple link and records the run', async () => {
    h.albums.mockResolvedValue([
      appleAlbum('1031580711', 'All This Noise - EP'),
      appleAlbum('2', 'Seaside Heights - Single'),
    ]);

    const result = await importMissingAppleMusicReleases(profileId);

    expect(result).toMatchObject({
      status: 'imported',
      albumsScanned: 2,
      imported: ['All This Noise'],
    });
    expect(h.upsertRelease).toHaveBeenCalledTimes(1);
    expect(h.upsertRelease.mock.calls[0][0]).toMatchObject({
      creatorProfileId: profileId,
      title: 'All This Noise',
      releaseType: 'ep',
      label: 'TALUS',
      upc: '0859712345678',
      artworkUrl: 'https://img/1000x1000.jpg',
      sourceType: 'ingested',
    });
    expect(h.upsertRelease.mock.calls[0][0].releaseDate.toISOString()).toBe(
      '2015-08-14T00:00:00.000Z'
    );
    expect(h.upsertProviderLink).toHaveBeenCalledWith(
      expect.objectContaining({
        releaseId: 'rel-all-this-noise',
        providerId: 'apple_music',
        externalId: null,
        metadata: { providerExternalId: '1031580711' },
      })
    );
    expect(h.bindIdentities).toHaveBeenCalledWith(expect.anything(), {
      ownerProfileId: profileId,
      releaseId: 'rel-all-this-noise',
      identities: [
        { kind: 'upc', value: '0859712345678' },
        { kind: 'apple_music_album', value: '1031580711' },
      ],
    });
    // Published like a Spotify import, or the public profile filters it out.
    expect(h.publish).toHaveBeenCalledWith({
      creatorProfileId: profileId,
      releaseId: 'rel-all-this-noise',
    });
    expect(h.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: profileId,
        providerId: 'apple_music',
        externalArtistId: '859547284',
        status: 'completed',
        missingCount: 1,
      })
    );
  });

  it.each(['shared', 'in_flight'])(
    'skips a %s album without writing a duplicate release or provider link',
    async kind => {
      h.albums.mockResolvedValue([appleAlbum('1031580711', 'All This Noise')]);
      h.resolveOwnership.mockResolvedValueOnce({ kind });

      const result = await importMissingAppleMusicReleases(profileId);

      expect(result).toMatchObject({ status: 'up_to_date', imported: [] });
      expect(h.resolveOwnership).toHaveBeenCalledWith(expect.anything(), {
        profileId,
        identities: [
          { kind: 'upc', value: '0859712345678' },
          { kind: 'apple_music_album', value: '1031580711' },
        ],
      });
      expect(h.upsertRelease).not.toHaveBeenCalled();
      expect(h.upsertProviderLink).not.toHaveBeenCalled();
      expect(h.publish).not.toHaveBeenCalled();
    }
  );

  it('records no authority so the weekly batch can move on', async () => {
    h.bound.mockResolvedValue(null);
    const result = await importMissingAppleMusicReleases(profileId);
    expect(result.status).toBe('no_authority');
    expect(h.albums).not.toHaveBeenCalled();
    expect(h.upsertRelease).not.toHaveBeenCalled();
    expect(h.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: profileId,
        providerId: 'apple_music',
        externalArtistId: 'unbound',
        status: 'failed',
        error: 'no_authority',
        albumsScanned: 0,
      })
    );
  });

  it('matches archived releases so a removed album is not imported again', async () => {
    h.albums.mockResolvedValue([appleAlbum('9', 'Seaside Heights - Single')]);
    await importMissingAppleMusicReleases(profileId);
    const clause = clauseText(h.releaseWhere);
    expect(clause).toMatch(/creator_profile_id/);
    expect(clause).not.toMatch(/deleted_at|deletedAt/);
    expect(h.upsertRelease).not.toHaveBeenCalled();
  });

  it('does nothing when Apple Music is unavailable', async () => {
    h.available.mockReturnValue(false);
    expect((await importMissingAppleMusicReleases(profileId)).status).toBe(
      'unavailable'
    );
    expect(h.bound).not.toHaveBeenCalled();
  });

  it('records a failed run instead of throwing', async () => {
    h.albums.mockRejectedValue(new Error('Apple 503'));
    const result = await importMissingAppleMusicReleases(profileId);
    expect(result).toMatchObject({ status: 'failed', error: 'Apple 503' });
    expect(h.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', error: 'Apple 503' })
    );
  });

  it('reports up to date when nothing is missing', async () => {
    h.albums.mockResolvedValue([appleAlbum('2', 'Seaside Heights - Single')]);
    const result = await importMissingAppleMusicReleases(profileId);
    expect(result.status).toBe('up_to_date');
    expect(h.upsertRelease).not.toHaveBeenCalled();
  });
});

describe('sweepAppleMusicCatalogCompletenessForCron', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.available.mockReturnValue(true);
    h.execute.mockResolvedValue({ rowCount: 3 });
  });

  it('skips the Apple scan when unavailable but still publishes old imports', async () => {
    h.available.mockReturnValue(false);
    expect(await sweepAppleMusicCatalogCompletenessForCron()).toEqual({
      profilesChecked: 0,
      releasesImported: 0,
      releasesCompleted: 0,
      releasesPublished: 3,
      failed: 0,
    });
    expect(h.due).not.toHaveBeenCalled();
  });
});

describe('publishUnapprovedAppleImports', () => {
  beforeEach(() => vi.clearAllMocks());

  it('publishes only Apple imports with no approval row', async () => {
    h.execute.mockResolvedValue({ rowCount: 2 });
    expect(await publishUnapprovedAppleImports()).toBe(2);
    const { sql: text, params } = new PgDialect().sqlToQuery(
      h.execute.mock.calls[0][0]
    );
    expect(text).toContain("r.metadata ->> 'importedFrom' = $1");
    expect(params).toEqual(['apple_music']);
    expect(text).toContain('NOT EXISTS');
    expect(text).toContain(
      'ON CONFLICT (creator_profile_id, asset_id) DO NOTHING'
    );
  });

  it('reports zero when the driver returns no row count', async () => {
    h.execute.mockResolvedValue({});
    expect(await publishUnapprovedAppleImports()).toBe(0);
  });
});
