import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const rows: Array<Record<string, unknown>> = [];
  let countTotal: number | null = null;
  let whereRows: unknown[] | null = null;
  const selectLimit = vi.fn(async () => rows.slice(0, 1));
  function whereResult() {
    const total = countTotal ?? rows.length;
    const query = Object.assign(Promise.resolve(whereRows ?? [{ total }]), {
      limit: selectLimit,
      orderBy: vi.fn(() => ({ limit: selectLimit })),
    });
    return query;
  }
  const selectWhere = vi.fn(() => whereResult());
  function joinable(): { where: typeof selectWhere; innerJoin: () => unknown } {
    return { where: selectWhere, innerJoin: vi.fn(() => joinable()) };
  }
  const selectFrom = vi.fn(() => joinable());
  const select = vi.fn(() => ({ from: selectFrom }));
  const insertReturning = vi.fn(async () => rows.slice(0, 1));
  const insertValues = vi.fn(() => ({ returning: insertReturning }));
  const insert = vi.fn(() => ({ values: insertValues }));
  const updateWhere = vi.fn(async () => undefined);
  const updateSet = vi.fn(() => ({ where: updateWhere }));
  const update = vi.fn(() => ({ set: updateSet }));
  const runAtomic = vi.fn(
    async (
      operation: (tx: {
        select: typeof select;
        insert: typeof insert;
      }) => Promise<unknown>
    ) => operation({ select, insert })
  );
  return {
    rows,
    setCountTotal(value: number | null) {
      countTotal = value;
    },
    setWhereRows(value: unknown[] | null) {
      whereRows = value;
    },
    select,
    selectFrom,
    selectWhere,
    selectLimit,
    insert,
    insertValues,
    insertReturning,
    update,
    updateSet,
    updateWhere,
    runAtomic,
  };
});

vi.mock('server-only', () => ({}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mocks.select,
    insert: mocks.insert,
    update: mocks.update,
  },
}));

vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mocks.runAtomic,
}));

import {
  createSmartLinkStore,
  findSmartLinkByCode,
  recordSmartLinkClick,
} from './store';

const SAMPLE = {
  code: 'abcd2345',
  query: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
  kind: 'track' as const,
  title: 'Creep',
  artistName: 'Radiohead',
  artworkUrl: null,
  providers: [
    {
      key: 'spotify',
      label: 'Spotify',
      url: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
    },
  ],
  isrc: 'GBAYE9200070',
  upc: null,
  providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
  createdByUserId: null,
  anonymousSubjectHash: 'anon-hash',
  anonymousMonth: new Date(Date.UTC(2026, 11, 1)),
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
};

describe('smart-link-mvp store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rows.length = 0;
    mocks.setCountTotal(null);
    mocks.setWhereRows(null);
    mocks.selectLimit.mockImplementation(async () => mocks.rows.slice(0, 1));
    mocks.insertReturning.mockImplementation(async () =>
      mocks.rows.slice(0, 1)
    );
    mocks.runAtomic.mockImplementation(
      async (
        operation: (tx: {
          select: typeof mocks.select;
          insert: typeof mocks.insert;
        }) => Promise<unknown>
      ) => operation({ select: mocks.select, insert: mocks.insert })
    );
  });

  it('finds by isrc, provider key, and code', async () => {
    mocks.rows.push(SAMPLE);
    const store = createSmartLinkStore();
    await expect(store.findByIsrc('GBAYE9200070')).resolves.toMatchObject({
      code: 'abcd2345',
      title: 'Creep',
    });
    await expect(
      store.findByProviderKeys(['spotify:70LcF31zb1H0PyJoS1Sx1r'])
    ).resolves.toMatchObject({ code: 'abcd2345' });
    await expect(findSmartLinkByCode('abcd2345')).resolves.toMatchObject({
      artistName: 'Radiohead',
      kind: 'track',
    });
  });

  it('returns null when no row matches', async () => {
    const store = createSmartLinkStore();
    await expect(store.findByIsrc('MISSING')).resolves.toBeNull();
    await expect(findSmartLinkByCode('zzzzzzzz')).resolves.toBeNull();
  });

  it('maps a claimed single recording to its release page with its services', async () => {
    mocks.selectLimit
      .mockResolvedValueOnce([
        {
          recordingId: 'rec-1',
          slug: 'creep-2',
          title: 'Creep',
          username: 'radiohead',
          artist: 'Radiohead',
        },
      ])
      .mockResolvedValueOnce([
        {
          releaseId: 'rel-1',
          releaseSlug: 'creep',
          trackSlug: 'creep',
          totalTracks: 1,
          artworkUrl: 'https://i.scdn.co/image/creep',
        },
      ]);
    mocks.setWhereRows([
      { providerId: 'spotify', url: 'https://open.spotify.com/track/x' },
      { providerId: 'deezer', url: 'https://www.deezer.com/album/1' },
    ]);
    const store = createSmartLinkStore();
    await expect(
      store.findCanonical({ isrc: 'GBAYE9200070' })
    ).resolves.toMatchObject({
      pageUrl: expect.stringMatching(/\/radiohead\/creep$/),
      title: 'Creep',
      artist: 'Radiohead',
      artworkUrl: 'https://i.scdn.co/image/creep',
      providers: [
        { key: 'spotify', label: 'Spotify' },
        { key: 'deezer', label: 'Deezer' },
      ],
    });
  });

  it('maps an album track recording to its nested track page', async () => {
    mocks.selectLimit
      .mockResolvedValueOnce([
        {
          recordingId: 'rec-1',
          slug: 'creep-2',
          title: 'Creep',
          username: 'radiohead',
          artist: 'Radiohead',
        },
      ])
      .mockResolvedValueOnce([
        {
          releaseId: 'rel-1',
          releaseSlug: 'pablo-honey',
          trackSlug: 'creep',
          totalTracks: 12,
          artworkUrl: null,
        },
      ]);
    mocks.setWhereRows([]);
    const store = createSmartLinkStore();
    await expect(
      store.findCanonical({ isrc: 'GBAYE9200070' })
    ).resolves.toMatchObject({
      pageUrl: expect.stringMatching(/\/radiohead\/pablo-honey\/creep$/),
    });
  });

  it('maps a claimed album provider link to its release page', async () => {
    mocks.selectLimit.mockResolvedValueOnce([
      {
        releaseId: 'rel-1',
        slug: 'never-say-a-word',
        title: 'Never Say A Word',
        artworkUrl: null,
        username: 'tim',
        artist: 'Tim White',
        providerId: 'spotify',
        externalId: null,
        url: 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
      },
    ]);
    mocks.setWhereRows([]);
    const store = createSmartLinkStore();
    await expect(
      store.findCanonical({
        providerKeys: ['album:spotify:5YkdYrO76wLf0fl62y5rSQ'],
      })
    ).resolves.toMatchObject({
      pageUrl: expect.stringMatching(/\/tim\/never-say-a-word$/),
    });
  });

  it('rejects a provider link whose URL only contains the id as a substring', async () => {
    mocks.selectLimit.mockResolvedValue([
      {
        releaseId: 'rel-1',
        slug: 'other',
        title: 'Other',
        artworkUrl: null,
        username: 'tim',
        artist: 'Tim White',
        providerId: 'deezer',
        externalId: null,
        url: 'https://www.deezer.com/album/15832',
      },
    ]);
    const store = createSmartLinkStore();
    await expect(
      store.findCanonical({ providerKeys: ['album:deezer:583'] })
    ).resolves.toBeNull();
  });

  it('prefers the earliest link over a later one that owns the key', async () => {
    mocks.selectLimit.mockResolvedValueOnce([
      {
        ...SAMPLE,
        code: 'u3ks5x9p',
        providerKey: 'apple_music:1624945512',
        providers: [
          {
            key: 'deezer',
            label: 'Deezer',
            url: 'https://www.deezer.com/track/3750996072',
          },
        ],
      },
      { ...SAMPLE, code: 'djchmxcb', providerKey: 'deezer:3750996072' },
    ]);
    const store = createSmartLinkStore();
    await expect(
      store.findByProviderKeys(['deezer:3750996072'])
    ).resolves.toMatchObject({ code: 'u3ks5x9p' });
  });

  it('finds a stored link by a provider it lists, not only its own key', async () => {
    mocks.selectLimit.mockResolvedValueOnce([
      {
        ...SAMPLE,
        code: 'u3ks5x9p',
        providerKey: 'apple_music:1624945512',
        providers: [
          {
            key: 'deezer',
            label: 'Deezer',
            url: 'https://www.deezer.com/track/37509960721',
          },
          {
            key: 'deezer',
            label: 'Deezer',
            url: 'https://www.deezer.com/track/3750996072',
          },
        ],
      },
    ]);
    const store = createSmartLinkStore();
    await expect(
      store.findByProviderKeys(['deezer:3750996072'])
    ).resolves.toMatchObject({ code: 'u3ks5x9p' });
  });

  it('skips canonical lookup without isrc', async () => {
    const store = createSmartLinkStore();
    await expect(store.findCanonical({ isrc: null })).resolves.toBeNull();
    await expect(store.findByProviderKeys([])).resolves.toBeNull();
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('counts anonymous admissions in the UTC month', async () => {
    mocks.rows.push(SAMPLE, SAMPLE);
    const store = createSmartLinkStore();
    await expect(
      store.countAnonymousInMonth('anon-hash', new Date(Date.UTC(2026, 11, 1)))
    ).resolves.toBe(2);
  });

  it('inserts under quota and maps the stored row', async () => {
    mocks.rows.push(SAMPLE);
    // First select (quota count) resolves via thenable; insert returns SAMPLE.
    mocks.insertReturning.mockResolvedValueOnce([SAMPLE]);
    const store = createSmartLinkStore();
    await expect(store.insertWithQuota(SAMPLE)).resolves.toMatchObject({
      code: 'abcd2345',
      title: 'Creep',
    });
    expect(mocks.runAtomic).toHaveBeenCalled();
  });

  it('returns conflict when anonymous monthly quota is full', async () => {
    mocks.setCountTotal(3);
    const store = createSmartLinkStore();
    await expect(store.insertWithQuota(SAMPLE)).resolves.toBe('conflict');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('returns conflict on unique violations and rethrows other errors', async () => {
    const store = createSmartLinkStore();
    mocks.runAtomic.mockRejectedValueOnce({ code: '23505' });
    await expect(store.insertWithQuota(SAMPLE)).resolves.toBe('conflict');

    mocks.runAtomic.mockRejectedValueOnce(new Error('db down'));
    await expect(store.insertWithQuota(SAMPLE)).rejects.toThrow('db down');
  });

  it('rejects anonymous inserts missing the quota month', async () => {
    const store = createSmartLinkStore();
    await expect(
      store.insertWithQuota({
        ...SAMPLE,
        anonymousMonth: null,
      })
    ).rejects.toThrow('Missing quota month');
  });

  it('records clicks', async () => {
    await recordSmartLinkClick('abcd2345');
    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.updateWhere).toHaveBeenCalled();
  });
});
