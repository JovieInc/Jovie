import { describe, expect, it } from 'vitest';
import { FREE_LINKS_PER_MONTH } from './contract';
import { createSmartLink } from './create-link';
import { providerKeysForLink } from './parse-input';
import type {
  CanonicalRelease,
  CreateLinkInput,
  LinkActor,
  NewStoredLink,
  ResolvedRelease,
  SmartLinkResolver,
  SmartLinkStore,
  StoredLink,
} from './types';

const ORIGIN = 'https://jov.ie';
const TRACK = 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r';

function release(overrides: Partial<ResolvedRelease> = {}): ResolvedRelease {
  return {
    title: 'Creep',
    artist: 'Radiohead',
    artworkUrl: null,
    isrc: 'GBAYE9200070',
    upc: null,
    providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
    providers: [
      {
        key: 'spotify',
        label: 'Spotify',
        url: TRACK,
      },
      {
        key: 'apple_music',
        label: 'Apple Music',
        url: 'https://music.apple.com/us/song/creep/1679849823',
      },
    ],
    ...overrides,
  };
}

/**
 * Durable row store shared across "sessions". A fresh SmartLinkStore handle
 * still sees prior inserts — the product contract for conversation reuse.
 */
function durableBacking() {
  const rows: NewStoredLink[] = [];
  let canonical: CanonicalRelease | null = null;
  const used = (hash: string, month: Date) =>
    rows.filter(
      row =>
        row.anonymousSubjectHash === hash &&
        row.anonymousMonth?.getTime() === month.getTime()
    ).length;

  function attachStore(): SmartLinkStore {
    return {
      async findByIsrc(isrc) {
        return rows.find(row => row.isrc === isrc) ?? null;
      },
      async findByUpc(upc) {
        return rows.find(row => row.upc === upc) ?? null;
      },
      async findByProviderKeys(keys) {
        return (
          rows.find(row =>
            providerKeysForLink(row).some(key => keys.includes(key))
          ) ?? null
        );
      },
      async findCanonical() {
        return canonical;
      },
      async countAnonymousInMonth(subjectHash, month) {
        return used(subjectHash, month);
      },
      async insertWithQuota(row) {
        if (
          rows.some(
            existing =>
              existing.code === row.code ||
              (row.isrc !== null && existing.isrc === row.isrc) ||
              (row.providerKey !== null &&
                existing.providerKey === row.providerKey)
          )
        ) {
          return 'conflict';
        }
        if (row.anonymousSubjectHash) {
          if (!row.anonymousMonth) throw new Error('Missing quota month');
          if (
            used(row.anonymousSubjectHash, row.anonymousMonth) >=
            FREE_LINKS_PER_MONTH
          ) {
            return 'conflict';
          }
        }
        rows.push(row);
        return row;
      },
    };
  }

  return {
    rows,
    attachStore,
    findByCode(code: string): StoredLink | null {
      return rows.find(row => row.code === code) ?? null;
    },
    setCanonical(value: CanonicalRelease | null) {
      canonical = value;
    },
  };
}

function fixtureResolver(calls: { n: number }): SmartLinkResolver {
  return {
    async resolveTrackUrl() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveIsrc() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveAlbumUrl() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveAlbumUpc() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async searchTracks() {
      calls.n += 1;
      return { ok: true, value: [] };
    },
    async resolveArtist() {
      calls.n += 1;
      return { ok: false, code: 'NOT_FOUND', retryable: false };
    },
  };
}

function session(
  store: SmartLinkStore,
  resolver: SmartLinkResolver,
  actor: LinkActor,
  allocateCode?: () => string
): CreateLinkInput {
  return {
    query: TRACK,
    origin: ORIGIN,
    actor,
    store,
    resolver,
    ...(allocateCode ? { allocateCode } : {}),
  };
}

describe('JOV-7663 create → canonical read → reuse → session persistence', () => {
  it('creates a real link, reads it by code, reuses it, and survives a fresh session', async () => {
    const db = durableBacking();
    const calls = { n: 0 };
    const resolver = fixtureResolver(calls);
    const actor: LinkActor = {
      userId: null,
      anonymousSubjectHash: 'synthetic-principal-jov-7663',
    };

    // Session A — create
    const created = await createSmartLink(
      session(db.attachStore(), resolver, actor, () => 'abcd2345')
    );
    expect(created.status).toBe('created');
    expect(created.shortUrl).toBe(`${ORIGIN}/l/abcd2345`);
    expect(created.pageUrl).toBe(`${ORIGIN}/l/abcd2345`);
    expect(created.claimUrl).toBe(`${ORIGIN}/l/abcd2345/claim`);
    expect(created.claimed).toBe(false);
    expect(calls.n).toBe(1);
    expect(db.rows).toHaveLength(1);

    // Canonical read of that link (signed-out page path)
    const read = db.findByCode('abcd2345');
    expect(read).not.toBeNull();
    expect(read?.title).toBe('Creep');
    expect(read?.artistName).toBe('Radiohead');
    expect(read?.providers.map(provider => provider.key)).toEqual([
      'spotify',
      'apple_music',
    ]);

    // Same-link reuse in session A (no second source I/O)
    const reused = await createSmartLink(
      session(db.attachStore(), resolver, actor)
    );
    expect(reused.status).toBe('existing');
    expect(reused.shortUrl).toBe(created.shortUrl);
    expect(calls.n).toBe(1);
    expect(db.rows).toHaveLength(1);

    // Fresh conversation/session — new store handle + new resolver counter
    // still returns the persisted link without a second admission.
    const freshCalls = { n: 0 };
    const fresh = await createSmartLink(
      session(db.attachStore(), fixtureResolver(freshCalls), {
        userId: null,
        anonymousSubjectHash: 'fresh-conversation-jov-7663',
      })
    );
    expect(fresh.status).toBe('existing');
    expect(fresh.shortUrl).toBe(created.shortUrl);
    expect(freshCalls.n).toBe(0);
    expect(db.findByCode('abcd2345')?.code).toBe('abcd2345');
  });

  it('returns the live artist/release page when findCanonical hits', async () => {
    const db = durableBacking();
    db.setCanonical({
      pageUrl: `${ORIGIN}/radiohead/creep`,
      title: 'Creep',
      artist: 'Radiohead',
      artworkUrl: null,
      providers: [],
    });
    const calls = { n: 0 };
    const result = await createSmartLink(
      session(db.attachStore(), fixtureResolver(calls), {
        userId: 'user_fixture',
        anonymousSubjectHash: null,
      })
    );
    expect(result.status).toBe('existing');
    expect(result.pageUrl).toBe(`${ORIGIN}/radiohead/creep`);
    expect(result.claimed).toBe(true);
    expect(result.claimUrl).toBeNull();
    expect(calls.n).toBe(0);
    expect(db.rows).toHaveLength(0);
  });

  it('never makes a new link for a song that was taken down', async () => {
    const db = durableBacking();
    const resolver = fixtureResolver({ n: 0 });
    const actor: LinkActor = {
      userId: 'user_team',
      anonymousSubjectHash: null,
    };
    await createSmartLink(
      session(db.attachStore(), resolver, actor, () => 'abcd2345')
    );
    db.rows[0] = { ...db.rows[0]!, providers: [] };

    const again = await createSmartLink(
      session(db.attachStore(), resolver, actor, () => 'wxyz6789')
    );
    expect(again).toMatchObject({ status: 'not_found', code: 'NOT_FOUND' });
    expect(db.rows).toHaveLength(1);
  });
});
