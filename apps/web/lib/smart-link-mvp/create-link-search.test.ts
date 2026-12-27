import { describe, expect, it, vi } from 'vitest';
import {
  anonymous,
  memory,
  ORIGIN,
  release,
  resolver,
} from '@/tests/helpers/smart-link-mvp';
import { createSmartLink } from './create-link';
import type { ResolvedRelease, TrackSearchHit } from './types';

const SPOTIFY = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
const APPLE_ALBUM_TRACK =
  'https://music.apple.com/us/album/never-gonna-give-you-up/1559885420?i=1559885421';

const rickroll: ResolvedRelease = release({
  title: 'Never Gonna Give You Up',
  artist: 'Rick Astley',
  isrc: 'GBARL9300135',
  providerKey: 'apple_music:1559885421',
  providers: [
    { key: 'apple_music', label: 'Apple Music', url: APPLE_ALBUM_TRACK },
    {
      key: 'spotify',
      label: 'Spotify',
      url: 'https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8',
    },
  ],
});

function hit(overrides: Partial<TrackSearchHit> = {}): TrackSearchHit {
  return {
    id: APPLE_ALBUM_TRACK,
    name: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    url: APPLE_ALBUM_TRACK,
    artworkUrl: null,
    ...overrides,
  };
}

async function seedCanonicalRecording(db: ReturnType<typeof memory>) {
  await db.store.insertWithQuota({
    code: 'u3ks5x9p',
    query: SPOTIFY,
    kind: 'track',
    title: 'Never Gonna Give You Up',
    artistName: 'Rick Astley',
    artworkUrl: null,
    providers: [{ key: 'spotify', label: 'Spotify', url: SPOTIFY }],
    isrc: 'GBARL9300135',
    upc: null,
    providerKey: 'spotify:4cOdK2wGLETKBW3PvgPWqT',
    createdByUserId: null,
    anonymousSubjectHash: null,
    createdAt: new Date('2026-12-17T18:19:35Z'),
    anonymousMonth: null,
  });
}

describe('createSmartLink from a song search', () => {
  it('reuses the recording link a resolved "Artist - Title" search names (artist-dash-title)', async () => {
    const db = memory();
    await seedCanonicalRecording(db);
    const resolveTrackUrl = vi.fn();
    const result = await createSmartLink({
      query: 'Rick Astley - Never Gonna Give You Up',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        resolveTrackUrl,
        async searchTracks() {
          return { ok: true, value: [hit({ release: rickroll })] };
        },
      },
      allocateCode: () => 'tgcw6ez8',
    });
    expect(result).toMatchObject({
      status: 'existing',
      code: 'u3ks5x9p',
      pageUrl: ORIGIN + '/l/u3ks5x9p',
      title: rickroll.title,
      artist: rickroll.artist,
    });
    expect(resolveTrackUrl).not.toHaveBeenCalled();
    expect(db.rows).toHaveLength(1);
  });

  it('keeps the resolved ISRC and every provider on a new link', async () => {
    const db = memory();
    const result = await createSmartLink({
      query: 'Rick Astley - Never Gonna Give You Up',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        async searchTracks() {
          return { ok: true, value: [hit({ release: rickroll })] };
        },
      },
      allocateCode: () => 'abcd2345',
    });
    expect(result.status).toBe('created');
    expect(db.rows[0]).toMatchObject({
      isrc: 'GBARL9300135',
      providerKey: 'apple_music:1559885421',
    });
    expect(db.rows[0]?.providers).toHaveLength(2);
  });

  it('offers song candidates when the artist lookup fails upstream (name-query-needs-choice)', async () => {
    const db = memory();
    const result = await createSmartLink({
      query: 'never gonna give you up rick astley',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        async resolveArtist() {
          return { ok: false, code: 'UPSTREAM_FAILURE', retryable: true };
        },
        async searchTracks() {
          return {
            ok: true,
            value: [
              hit({ release: rickroll }),
              hit({
                id: 'b',
                name: 'Never Gonna Give You Up (Cake Mix)',
                url: 'https://music.apple.com/us/song/1612648434',
              }),
            ],
          };
        },
      },
    });
    expect(result.status).toBe('needs_choice');
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates?.[0]).not.toHaveProperty('release');
    expect(db.rows).toHaveLength(0);
  });

  it('searches the song while the artist lookup is still running', async () => {
    const db = memory();
    const order: string[] = [];
    let finishArtist: () => void = () => {};
    const result = createSmartLink({
      query: 'never gonna give you up rick astley',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        resolveArtist() {
          order.push('artist');
          return new Promise(resolve => {
            finishArtist = () =>
              resolve({ ok: false, code: 'NOT_FOUND', retryable: false });
          });
        },
        async searchTracks() {
          order.push('song');
          return { ok: true, value: [hit(), hit({ id: 'b' })] };
        },
      },
    });
    await vi.waitFor(() => expect(order).toEqual(['artist', 'song']));
    finishArtist();
    await expect(result).resolves.toMatchObject({ status: 'needs_choice' });
  });

  it('reports an upstream failure when both the artist and song lookups fail', async () => {
    const db = memory();
    const result = await createSmartLink({
      query: 'never gonna give you up rick astley',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        async resolveArtist() {
          return { ok: false, code: 'UPSTREAM_FAILURE', retryable: true };
        },
        async searchTracks() {
          return { ok: false, code: 'UPSTREAM_FAILURE', retryable: true };
        },
      },
    });
    expect(result).toMatchObject({ status: 'error', code: 'UPSTREAM_FAILURE' });
    expect(db.rows).toHaveLength(0);
  });

  it('does not search songs for an explicit artist request', async () => {
    const db = memory();
    const searchTracks = vi.fn();
    const result = await createSmartLink({
      query: 'Radiohead',
      kind: 'artist',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: { ...resolver({ n: 0 }), searchTracks },
    });
    expect(result.status).toBe('needs_choice');
    expect(searchTracks).not.toHaveBeenCalled();
  });
});
