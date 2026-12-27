import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '4Z8W4fKeB5YxbusRsdQVPb';
const B = '1Xyo4u8uXC1ZmMpatF05PJ';

const mocks = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  tracks: vi.fn(),
  albums: vi.fn(),
  artistsBatch: vi.fn(),
  isrc: vi.fn(),
  findOrCreate: vi.fn(),
  ensure: vi.fn(),
  warn: vi.fn(),
  after: vi.fn(),
}));

vi.mock('next/server', () => ({ after: mocks.after }));
vi.mock('@/lib/db', () => {
  const select = () => ({
    from: () => ({
      innerJoin: () => ({ where: async () => [] }),
      where: () => ({
        limit: async () => (mocks.row ? [mocks.row] : []),
      }),
    }),
  });
  const update = () => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        mocks.updates.push(values);
      },
    }),
  });
  return { db: { select, update } };
});
vi.mock('@/lib/spotify', () => ({
  getSpotifyTracks: mocks.tracks,
  getSpotifyAlbums: mocks.albums,
  getSpotifyArtistsBatch: mocks.artistsBatch,
}));
vi.mock('@/lib/discography/provider-links', () => ({
  lookupSpotifyByIsrc: mocks.isrc,
}));
vi.mock('@/lib/discography/artist-queries/artist-crud', () => ({
  findOrCreateArtist: mocks.findOrCreate,
}));
vi.mock('@/lib/discography/exact-artist-profile-ensure', () => ({
  ensureUnclaimedArtistProfileForSmartLinkCredit: mocks.ensure,
}));
vi.mock('@/lib/error-tracking', () => ({ captureWarning: mocks.warn }));
vi.mock('@/lib/profile/public-profile-indexing-policy', () => ({
  isPublicProfileIndexable: () => true,
}));

describe('materializeSmartLinkArtistCredits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updates = [];
    mocks.row = {
      providers: [
        {
          key: 'spotify',
          url: `https://open.spotify.com/track/${'t'.repeat(22)}`,
        },
      ],
      isrc: 'GBAYE9200070',
      artistCredits: null,
    };
    mocks.findOrCreate.mockImplementation(
      async (input: { spotifyId: string }) => ({
        id: `registry-${input.spotifyId}`,
      })
    );
    mocks.ensure.mockResolvedValue({ status: 'created', handle: 'lead' });
  });

  it('stores exact credits and ensures a profile for each one', async () => {
    mocks.tracks.mockResolvedValue([
      {
        artists: [
          { id: A, name: 'Lead' },
          { id: B, name: 'Guest' },
        ],
      },
    ]);
    const { materializeSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    await materializeSmartLinkArtistCredits('abcd2345');
    expect(mocks.updates[0]).toMatchObject({
      artistCredits: [
        { name: 'Lead', spotifyId: A },
        { name: 'Guest', spotifyId: B },
      ],
    });
    expect(mocks.findOrCreate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Guest', spotifyId: B })
    );
    expect(mocks.ensure).toHaveBeenCalledWith(`registry-${B}`);
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it('marks a failed lookup for retry and reports it', async () => {
    mocks.tracks.mockResolvedValue([]);
    const { materializeSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    await materializeSmartLinkArtistCredits('abcd2345');
    expect(mocks.updates[0]).toMatchObject({ artistCredits: [] });
    expect(mocks.updates[0]?.artistCreditsCheckedAt).toBeInstanceOf(Date);
    expect(mocks.ensure).not.toHaveBeenCalled();
    expect(mocks.warn).toHaveBeenCalledWith(
      'Smart link artist credit lookup failed',
      null,
      expect.objectContaining({ smartLinkCode: 'abcd2345' })
    );
  });

  it('falls back to an ISRC lookup when the link has no Spotify URL', async () => {
    mocks.row = { providers: [], isrc: 'GBAYE9200070', artistCredits: null };
    mocks.isrc.mockResolvedValue({ trackId: 'x'.repeat(22) });
    mocks.tracks.mockResolvedValue([{ artists: [{ id: A, name: 'Lead' }] }]);
    const { materializeSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    await materializeSmartLinkArtistCredits('abcd2345');
    expect(mocks.tracks).toHaveBeenCalledWith(['x'.repeat(22)]);
    expect(mocks.ensure).toHaveBeenCalledWith(`registry-${A}`);
  });

  it('reports a conflicted profile and keeps going', async () => {
    mocks.tracks.mockResolvedValue([
      {
        artists: [
          { id: A, name: 'Lead' },
          { id: B, name: 'Guest' },
        ],
      },
    ]);
    mocks.ensure
      .mockResolvedValueOnce({ status: 'conflicted', handle: null })
      .mockResolvedValueOnce({ status: 'created', handle: 'guest' });
    const { materializeSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    await materializeSmartLinkArtistCredits('abcd2345');
    expect(mocks.ensure).toHaveBeenCalledTimes(2);
    expect(mocks.warn).toHaveBeenCalledWith(
      'Smart link artist profile not ensured',
      null,
      expect.objectContaining({ spotifyId: A, status: 'conflicted' })
    );
  });

  it('never throws when the store fails', async () => {
    mocks.row = null;
    const { materializeSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    await expect(
      materializeSmartLinkArtistCredits('abcd2345')
    ).resolves.toBeUndefined();
  });
});

describe('scheduleSmartLinkArtistCredits', () => {
  it('materializes after the response, not inline', async () => {
    mocks.row = null;
    mocks.after.mockReset();
    const { scheduleSmartLinkArtistCredits } = await import(
      './artist-credits.server'
    );
    scheduleSmartLinkArtistCredits('abcd2345');
    expect(mocks.after).toHaveBeenCalledTimes(1);
    await expect(mocks.after.mock.calls[0]?.[0]?.()).resolves.toBeUndefined();
  });
});

it.each([
  ['verified', A, true],
  ['verified', B, false],
  ['pending', A, false],
  ['disputed', A, false],
  ['taken_down', A, false],
] as const)(
  'checks %s identity %s against the exact Spotify credit',
  async (status, spotifyArtistId, expected) => {
    const { loadCreditProfiles } = await import('./artist-credits.server');
    mocks.row = {
      profileId: 'p1',
      handle: 'artist',
      spotifyId: A,
      isClaimed: true,
      settings: {
        claimVerification: {
          schema: 'jovie-claim-verification/v1',
          status,
          spotifyArtistId,
          requestedAt: '2026-01-01',
          reach: {},
          proofMethod: 'operator',
        },
      },
    };
    expect((await loadCreditProfiles([A])).get(A)?.verified).toBe(expected);
  }
);
