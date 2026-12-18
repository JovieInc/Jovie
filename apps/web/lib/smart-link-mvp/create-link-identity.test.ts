import { describe, expect, it, vi } from 'vitest';

import {
  anonymous,
  memory,
  ORIGIN,
  release,
  resolver,
} from '@/tests/helpers/smart-link-mvp';

import { createSmartLink } from './create-link';

import type {
  CanonicalRelease,
  LinkIdentity,
  NewStoredLink,
  SmartLinkResolver,
} from './types';

/** Tim White, "Never Say A Word": a claimed single (JOV-17465 corpus). */
const CLAIMED: CanonicalRelease = {
  pageUrl: 'https://jov.ie/tim/never-say-a-word',
  title: 'Never Say A Word',
  artist: 'Tim White',
  artworkUrl: 'https://i.scdn.co/image/never-say-a-word',
  providers: [
    {
      key: 'apple_music',
      label: 'Apple Music',
      url: 'https://music.apple.com/us/album/never-say-a-word-single/1745083990',
    },
    {
      key: 'deezer',
      label: 'Deezer',
      url: 'https://www.deezer.com/album/583315242',
    },
    {
      key: 'spotify',
      label: 'Spotify',
      url: 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
    },
  ],
};
const CLAIMED_ISRC = 'QM4TX2430739';
const CLAIMED_UPC = '198391390616';
const CLAIMED_ALBUM_KEYS = [
  'album:spotify:5YkdYrO76wLf0fl62y5rSQ',
  'album:apple_music:1745083990',
  'album:deezer:583315242',
];

function claimedCatalog(db: ReturnType<typeof memory>) {
  const seen: LinkIdentity[] = [];
  db.store.findCanonical = async identity => {
    seen.push(identity);
    const hit =
      identity.isrc === CLAIMED_ISRC ||
      identity.upc === CLAIMED_UPC ||
      (identity.providerKeys ?? []).some(key =>
        CLAIMED_ALBUM_KEYS.includes(key)
      );
    return hit ? CLAIMED : null;
  };
  return seen;
}

function spy(overrides: Partial<SmartLinkResolver> = {}) {
  const calls = { n: 0 };
  return { calls, resolver: { ...resolver(calls), ...overrides } };
}

function input(
  query: string,
  db: ReturnType<typeof memory>,
  linkResolver: SmartLinkResolver
) {
  return {
    query,
    origin: ORIGIN,
    actor: anonymous,
    store: db.store,
    resolver: linkResolver,
    allocateCode: () => 'newlink2',
  };
}

function storedLink(overrides: Partial<NewStoredLink>): NewStoredLink {
  return {
    code: 'u3ks5x9p',
    query: 'GBARL9300135',
    kind: 'track',
    title: 'Never Gonna Give You Up',
    artistName: 'Rick Astley',
    artworkUrl: null,
    providers: [],
    isrc: null,
    upc: null,
    providerKey: null,
    createdByUserId: null,
    anonymousSubjectHash: 'someone-else',
    createdAt: new Date('2026-12-17T18:19:35Z'),
    anonymousMonth: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

describe('createSmartLink: claimed releases return the claimed page', () => {
  it.each([
    ['Spotify', 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ'],
    [
      'Apple Music',
      'https://music.apple.com/us/album/never-say-a-word-single/1745083990',
    ],
    ['Deezer', 'https://www.deezer.com/album/583315242'],
  ])(
    'returns the claimed page for a %s album URL without resolving',
    async (_provider, query) => {
      const db = memory();
      claimedCatalog(db);
      const { calls, resolver: linkResolver } = spy();
      const result = await createSmartLink(input(query, db, linkResolver));
      expect(result).toMatchObject({
        status: 'existing',
        pageUrl: CLAIMED.pageUrl,
        claimed: true,
        claimUrl: null,
        artworkUrl: CLAIMED.artworkUrl,
      });
      expect(result.providers?.map(provider => provider.key)).toEqual([
        'apple_music',
        'deezer',
        'spotify',
      ]);
      expect(calls.n).toBe(0);
      expect(db.rows).toHaveLength(0);
    }
  );

  it.each([
    ['Spotify', 'https://open.spotify.com/track/4q3AmpMI83wv5zHJYyXQsH'],
    [
      'Apple Music',
      'https://music.apple.com/us/song/never-say-a-word/1745083991',
    ],
    ['Deezer', 'https://www.deezer.com/track/2801600000'],
  ])(
    'returns the claimed page for a %s track URL once its ISRC resolves',
    async (_provider, query) => {
      const db = memory();
      claimedCatalog(db);
      const resolveTrackUrl = vi.fn().mockResolvedValue({
        ok: true,
        value: release({
          title: 'Never Say A Word',
          artist: 'Tim White',
          isrc: CLAIMED_ISRC,
          upc: CLAIMED_UPC,
          providerKey: null,
          providers: [{ key: 'spotify', label: 'Spotify', url: query }],
        }),
      });
      const { resolver: linkResolver } = spy({ resolveTrackUrl });
      const result = await createSmartLink(input(query, db, linkResolver));
      expect(result).toMatchObject({
        status: 'existing',
        pageUrl: CLAIMED.pageUrl,
        claimed: true,
      });
      expect(resolveTrackUrl).toHaveBeenCalledOnce();
      expect(db.rows).toHaveLength(0);
    }
  );

  it('returns the claimed page for the ISRC of a claimed recording', async () => {
    const db = memory();
    claimedCatalog(db);
    const { calls, resolver: linkResolver } = spy();
    const result = await createSmartLink(input(CLAIMED_ISRC, db, linkResolver));
    expect(result).toMatchObject({
      status: 'existing',
      pageUrl: CLAIMED.pageUrl,
    });
    expect(calls.n).toBe(0);
  });

  it('prefers the claimed page over an unclaimed link stored before the claim', async () => {
    const db = memory();
    db.rows.push(
      storedLink({
        code: 'unkpp2zj',
        query: 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
        title: 'Never Say A Word',
        upc: CLAIMED_UPC,
        providerKey: 'album:spotify:5YkdYrO76wLf0fl62y5rSQ',
        providers: [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
          },
        ],
      })
    );
    const seen = claimedCatalog(db);
    db.store.findCanonical = async identity => {
      seen.push(identity);
      return identity.upc === CLAIMED_UPC ? CLAIMED : null;
    };
    const { calls, resolver: linkResolver } = spy();
    const result = await createSmartLink(
      input(
        'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ',
        db,
        linkResolver
      )
    );
    expect(result).toMatchObject({
      status: 'existing',
      pageUrl: CLAIMED.pageUrl,
      claimed: true,
    });
    expect(seen.at(-1)).toMatchObject({ upc: CLAIMED_UPC });
    expect(calls.n).toBe(0);
  });
});

describe('createSmartLink: any listed provider id returns its link', () => {
  const listed = () =>
    storedLink({
      isrc: 'GBARL9300135',
      providerKey: 'apple_music:1624945512',
      providers: [
        {
          key: 'apple_music',
          label: 'Apple Music',
          url: 'https://music.apple.com/gb/song/1624945512',
        },
        {
          key: 'deezer',
          label: 'Deezer',
          url: 'https://www.deezer.com/track/3750996072',
        },
        {
          key: 'spotify',
          label: 'Spotify',
          url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
        },
        {
          key: 'youtube',
          label: 'YouTube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
      ],
    });

  it('returns the stored link for a Deezer track it lists, without resolving', async () => {
    const db = memory();
    db.rows.push(listed());
    const { calls, resolver: linkResolver } = spy();
    const result = await createSmartLink(
      input('https://www.deezer.com/track/3750996072', db, linkResolver)
    );
    expect(result).toMatchObject({ status: 'existing', code: 'u3ks5x9p' });
    expect(calls.n).toBe(0);
    expect(db.rows).toHaveLength(1);
  });

  it('returns the earliest link even when a later duplicate owns the key', async () => {
    const db = memory();
    db.rows.push(
      listed(),
      storedLink({
        code: 'djchmxcb',
        query: 'https://www.deezer.com/track/3750996072',
        title: 'Never Gonna Give You Up (Remastered 2022)',
        isrc: 'GB5KW2103369',
        providerKey: 'deezer:3750996072',
        createdAt: new Date('2026-12-17T18:25:43Z'),
        providers: [
          {
            key: 'deezer',
            label: 'Deezer',
            url: 'https://www.deezer.com/track/3750996072',
          },
        ],
      })
    );
    const { calls, resolver: linkResolver } = spy();
    const result = await createSmartLink(
      input('https://www.deezer.com/track/3750996072', db, linkResolver)
    );
    expect(result).toMatchObject({ status: 'existing', code: 'u3ks5x9p' });
    expect(calls.n).toBe(0);
  });

  it('returns the stored link when a resolved provider is already listed', async () => {
    const db = memory();
    db.rows.push(listed());
    const resolveTrackUrl = vi.fn().mockResolvedValue({
      ok: true,
      value: release({
        title: 'Never Gonna Give You Up (Remastered 2022)',
        artist: 'Rick Astley',
        isrc: 'GB5KW2103369',
        providerKey: 'spotify:0yNttAVwMr39qyODHNIkrY',
        providers: [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://open.spotify.com/track/0yNttAVwMr39qyODHNIkrY',
          },
          {
            key: 'deezer',
            label: 'Deezer',
            url: 'https://www.deezer.com/track/3750996072',
          },
        ],
      }),
    });
    const { resolver: linkResolver } = spy({ resolveTrackUrl });
    const result = await createSmartLink(
      input(
        'https://open.spotify.com/track/0yNttAVwMr39qyODHNIkrY',
        db,
        linkResolver
      )
    );
    expect(result).toMatchObject({ status: 'existing', code: 'u3ks5x9p' });
    expect(db.rows).toHaveLength(1);
  });

  it('never reuses a track link for another track on the same album UPC', async () => {
    const db = memory();
    db.rows.push(
      storedLink({
        code: 'track001',
        isrc: 'USRC10000001',
        upc: '5059460202801',
        providerKey: 'spotify:aaaaaaaaaaaaaaaaaaaaa1',
        providers: [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://open.spotify.com/track/aaaaaaaaaaaaaaaaaaaaa1',
          },
        ],
      })
    );
    const resolveTrackUrl = vi.fn().mockResolvedValue({
      ok: true,
      value: release({
        isrc: 'USRC10000002',
        upc: '5059460202801',
        providerKey: 'spotify:aaaaaaaaaaaaaaaaaaaaa2',
        providers: [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://open.spotify.com/track/aaaaaaaaaaaaaaaaaaaaa2',
          },
        ],
      }),
    });
    const { resolver: linkResolver } = spy({ resolveTrackUrl });
    const result = await createSmartLink(
      input(
        'https://open.spotify.com/track/aaaaaaaaaaaaaaaaaaaaa2',
        db,
        linkResolver
      )
    );
    expect(result).toMatchObject({ status: 'created', code: 'newlink2' });
    expect(db.rows).toHaveLength(2);
  });
});
