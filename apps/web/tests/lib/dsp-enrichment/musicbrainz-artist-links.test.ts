import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { discogRecordings, discogReleaseTracks } from '@/lib/db/schema/content';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import { socialLinks } from '@/lib/db/schema/links';
import { matchedArtistDestinations } from '@/lib/discography/unclaimed-artist-enrichment';
import {
  processDspArtistDiscoveryJob,
  processDspArtistDiscoveryJobStandalone,
} from '@/lib/dsp-enrichment/jobs/dsp-artist-discovery';
import { matchesSpotifyArtist } from '@/lib/dsp-enrichment/jobs/musicbrainz-artist-links';

const mocks = vi.hoisted(() => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn() },
  artist: vi.fn(),
  recordings: vi.fn(),
  resolve: vi.fn(),
  wikidata: vi.fn(),
  retry: vi.fn(),
  match: vi.fn(),
  link: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mocks.db }));
vi.mock('@/lib/entity/resolve', () => ({ resolveEntityIds: mocks.resolve }));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: mocks.wikidata }));
vi.mock('@/lib/ingestion/jobs', () => ({
  enqueueDspArtistDiscoveryJob: mocks.retry,
  enqueueDspTrackEnrichmentJob: vi.fn(),
}));
vi.mock('@/lib/dsp-enrichment/enrichment-status', () => ({
  setEnrichmentJobStatus: vi.fn(),
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  isMusicBrainzAvailable: () => true,
  bulkLookupMusicBrainzByIsrc: mocks.recordings,
  getMusicBrainzArtist: mocks.artist,
}));

const spotifyId = '1234567890123456789012';
const payload = {
  creatorProfileId: '8473a72f-51a0-4ce0-8739-4facfd89a7a5',
  spotifyArtistId: spotifyId,
  targetProviders: ['musicbrainz'],
  dedupKey: 'fixture',
};
const tracks = ['USAAA2600001', 'USAAA2600002', 'USAAA2600003'].map(
  (isrc, i) => ({ isrc, id: String(i), title: `Song ${i}` })
);
const upc = '123456789012';
const channel = 'UC12345678901234567890Ab';
const youtube = `https://www.youtube.com/channel/${channel}`;
const soundcloud = 'https://soundcloud.com/echo';
const name = 'Echo';
const relation = (type: string, resource: string) => ({
  type,
  url: { resource },
});
const anchor = relation(
  'streaming music',
  `https://open.spotify.com/artist/${spotifyId}`
);
const accounts = [
  relation('youtube', youtube),
  relation('soundcloud', soundcloud),
  relation('wikidata', 'https://www.wikidata.org/wiki/Q42'),
];
const artist = { id: 'winner', name, relations: [anchor, ...accounts] };
const existing: { platform: string; url: string }[] = [];

function claims(properties: Record<string, string>) {
  const entries = Object.entries(properties).map(([key, value]) => [
    key,
    [{ rank: 'normal', mainsnak: { datavalue: { value } } }],
  ]);
  mocks.wikidata.mockResolvedValue({
    ok: true,
    json: async () => ({
      entities: { Q42: { id: 'Q42', claims: Object.fromEntries(entries) } },
    }),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  existing.length = 0;
  mocks.artist.mockResolvedValue(artist);
  mocks.recordings.mockResolvedValue(
    new Map(
      tracks.map(t => [
        t.isrc,
        {
          ...t,
          'artist-credit': [{ artist: { id: 'winner', name } }],
          releases: [{ barcode: upc }],
        },
      ])
    )
  );
  claims({ P434: 'winner', P2397: channel, P3040: 'echo' });
  mocks.db.select.mockReturnValue({
    from: (table: unknown) => {
      if (table === discogReleaseTracks) {
        return {
          innerJoin: () => ({
            where: async () => [{ recordingId: tracks[0].id, upc }],
          }),
        };
      }
      if (table === socialLinks) return { where: async () => existing };
      if (table === discogRecordings) {
        return { where: () => ({ orderBy: () => ({ limit: () => tracks }) }) };
      }
      return {
        where: () => ({
          limit: () => [
            { id: payload.creatorProfileId, displayName: name, spotifyId },
          ],
        }),
      };
    },
  });
  mocks.db.insert.mockImplementation((table: unknown) => ({
    values: (row: unknown) => {
      if (table === dspArtistMatches) {
        mocks.match(row);
        return {
          onConflictDoUpdate: () => ({ returning: () => [{ id: 'match' }] }),
        };
      }
      expect(table).toBe(socialLinks);
      return { onConflictDoNothing: () => mocks.link(row) };
    },
  }));
  mocks.db.update.mockReturnValue({ set: () => ({ where: vi.fn() }) });
});
afterEach(() => vi.useRealTimers());

async function discover() {
  const result = processDspArtistDiscoveryJobStandalone(payload);
  await vi.runAllTimersAsync();
  return result;
}

describe('background MusicBrainz artist links', () => {
  describe('shared-name safeguards with synthetic provider IDs', () => {
    const otherId = '2222222222222222222222';
    const spotifyPage = (id: string) => ({
      type: 'streaming music',
      'type-id': 'streaming',
      url: { id, resource: `https://open.spotify.com/artist/${id}` },
    });

    it('Sasha: an uncorroborated second page is ambiguous in either order', () => {
      const own = spotifyPage(spotifyId);
      const other = spotifyPage(otherId);
      for (const relations of [
        [own, other],
        [other, own],
      ]) {
        const entry = { id: 'dj', name: 'Sasha', relations };
        expect(matchesSpotifyArtist(entry, spotifyId)).toBe(false);
        expect(matchesSpotifyArtist(entry, otherId)).toBe(false);
      }
    });

    it('Tourist: agreement on one channel does not resolve a second Vevo channel', () => {
      const entry = {
        id: 'uk',
        name: 'Tourist',
        relations: [channel, 'UC2222222222222222222222'].map(id => ({
          type: 'youtube',
          'type-id': 'youtube',
          url: { id, resource: `https://www.youtube.com/channel/${id}` },
        })),
      };
      expect(matchedArtistDestinations(entry, [youtube])).toEqual([]);
    });

    it('MUNA: identical names and an ended match cannot transfer a page', () => {
      const own = spotifyPage(spotifyId);
      const other = spotifyPage(otherId);
      const band = { id: 'band', name: 'MUNA', relations: [own, own] };
      const namesake = {
        id: 'namesake',
        name: band.name,
        relations: [other, { ...own, ended: true }],
      };
      expect(matchesSpotifyArtist(band, spotifyId)).toBe(true);
      expect(matchesSpotifyArtist(namesake, spotifyId)).toBe(false);
      expect(matchesSpotifyArtist(band, otherId)).toBe(false);
    });
  });

  it('uses the confirmed response once and publishes only independent agreements', async () => {
    const result = await discover();
    expect(result.errors).toEqual([]);
    expect(result.matches[0].status).toBe('auto_confirmed');
    expect(mocks.artist).toHaveBeenCalledTimes(1);
    expect(mocks.resolve).toHaveBeenCalledWith(
      db,
      payload.creatorProfileId,
      'winner',
      anchor.url.resource,
      artist
    );
    expect(mocks.link.mock.calls.map(([row]) => row.platform).sort()).toEqual([
      'soundcloud',
      'youtube',
    ]);
    for (const [row] of mocks.link.mock.calls) {
      expect(row).toMatchObject({
        verificationStatus: 'verified',
        isActive: true,
      });
    }
  });

  it('keeps a repeated single source private and drops disagreement', async () => {
    mocks.artist.mockResolvedValue({
      ...artist,
      relations: [...artist.relations, relation('video channel', youtube)],
    });
    claims({ P434: 'winner', P3040: 'other' });
    await discover();
    expect(mocks.link).not.toHaveBeenCalled();
    expect(
      mocks.match.mock.calls[0][0].confidenceBreakdown.meta.linkSuggestions
    ).toEqual([
      expect.objectContaining({ platform: 'youtube', verified: false }),
    ]);
  });

  it('does not fold channel ID case or count a SoundCloud track as an account', async () => {
    claims({
      P434: 'winner',
      P2397: channel.replace('Ab', 'ab'),
      P3040: 'echo',
    });
    mocks.artist.mockResolvedValue({
      ...artist,
      relations: [
        anchor,
        accounts[0],
        accounts[2],
        relation('soundcloud', `${soundcloud}/song`),
      ],
    });
    await discover();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it.each([
    { ...artist, id: 'same-name-other-id' },
    {
      ...artist,
      relations: [
        relation(
          'streaming music',
          'https://open.spotify.com/artist/2222222222222222222222'
        ),
        ...accounts,
      ],
    },
    { ...artist, relations: [anchor] },
    {
      ...artist,
      relations: [
        anchor,
        { ...accounts[0], ended: true },
        { ...accounts[1], end: '2025' },
      ],
    },
  ])(
    'does not infer accounts from a shared name, absent or ended links: %#',
    async response => {
      mocks.artist.mockResolvedValue(response);
      const result = await discover();
      expect(result.errors).toEqual([]);
      expect(mocks.wikidata).not.toHaveBeenCalled();
      expect(mocks.link).not.toHaveBeenCalled();
      expect(
        mocks.match.mock.calls[0][0].confidenceBreakdown.meta.linkSuggestions
      ).toBeUndefined();
    }
  );

  it('preserves typed accounts including a different URL on the same platform', async () => {
    existing.push(
      { platform: 'youtube', url: youtube },
      { platform: 'soundcloud', url: 'https://soundcloud.com/mine' }
    );
    await discover();
    expect(mocks.link).not.toHaveBeenCalled();
    expect(mocks.db.update).not.toHaveBeenCalledWith(socialLinks);
  });

  it('finishes standalone during an outage and imports on queue recovery', async () => {
    mocks.artist.mockRejectedValueOnce(new Error('503'));
    await discover();
    expect(mocks.retry).toHaveBeenCalledWith({
      creatorProfileId: payload.creatorProfileId,
      spotifyArtistId: spotifyId,
      targetProviders: ['musicbrainz'],
    });
    expect(mocks.match).not.toHaveBeenCalled();
    mocks.recordings.mockRejectedValueOnce(new Error('503'));
    await expect(processDspArtistDiscoveryJob(db, payload)).rejects.toThrow(
      'MusicBrainz unavailable'
    );
    const retry = processDspArtistDiscoveryJob(db, payload);
    await vi.runAllTimersAsync();
    expect((await retry).errors).toEqual([]);
    expect(mocks.link).toHaveBeenCalledTimes(2);
  });
});
