import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const rows: Array<Record<string, unknown>> = [];
  let countTotal: number | null = null;
  const selectLimit = vi.fn(async () => rows.slice(0, 1));
  function whereResult() {
    const total = countTotal ?? rows.length;
    const query = Object.assign(Promise.resolve([{ total }]), {
      limit: selectLimit,
    });
    return query;
  }
  const selectWhere = vi.fn(() => whereResult());
  const selectFrom = vi.fn(() => ({
    where: selectWhere,
    innerJoin: vi.fn(() => ({ where: selectWhere })),
  }));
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
      store.findByProviderKey('spotify:70LcF31zb1H0PyJoS1Sx1r')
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

  it('maps canonical public recordings to /{user}/{slug}', async () => {
    mocks.rows.push({
      slug: 'creep',
      title: 'Creep',
      username: 'radiohead',
      artist: 'Radiohead',
      isPublic: true,
    });
    const store = createSmartLinkStore();
    await expect(
      store.findCanonical({ isrc: 'GBAYE9200070' })
    ).resolves.toMatchObject({
      pageUrl: expect.stringMatching(/\/radiohead\/creep$/),
      title: 'Creep',
      artist: 'Radiohead',
    });
  });

  it('skips canonical lookup without isrc', async () => {
    const store = createSmartLinkStore();
    await expect(store.findCanonical({ isrc: null })).resolves.toBeNull();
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
