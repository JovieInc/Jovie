import { describe, expect, it, vi } from 'vitest';

import {
  anonymous,
  memory,
  ORIGIN,
  release,
  resolver,
} from '@/tests/helpers/smart-link-mvp';

import { createSmartLink } from './create-link';

import type { SmartLinkResolver } from './types';

describe('createSmartLink album inputs', () => {
  it.each([
    [
      'a Spotify album URL',
      'https://open.spotify.com/album/004cO09qifdWIKgEoJaGeV',
      'album:spotify:004cO09qifdWIKgEoJaGeV',
    ],
    [
      'an Apple Music album URL',
      'https://music.apple.com/us/album/motion-sickness/1256607808',
      'album:apple_music:1256607808',
    ],
    [
      'a Deezer album URL',
      'https://www.deezer.com/album/384037361',
      'album:deezer:384037361',
    ],
  ] as const)(
    'creates a release link from %s as an album, not a track',
    async (_label, query, providerKey) => {
      const db = memory();
      const resolveAlbumUrl = vi.fn().mockResolvedValue({
        ok: true,
        value: release({
          isrc: null,
          upc: '5059460202801',
          providerKey,
          providers: [
            {
              key: 'spotify',
              label: 'Spotify',
              url: 'https://open.spotify.com/album/004cO09qifdWIKgEoJaGeV',
            },
          ],
        }),
      });
      const resolveTrackUrl = vi.fn();
      const build = (): SmartLinkResolver => ({
        ...resolver({ n: 0 }),
        resolveTrackUrl,
        resolveAlbumUrl,
      });
      const result = await createSmartLink({
        query,
        origin: ORIGIN,
        actor: anonymous,
        store: db.store,
        resolver: build(),
        allocateCode: () => 'album234',
      });
      expect(result).toMatchObject({ status: 'created', code: 'album234' });
      expect(resolveTrackUrl).not.toHaveBeenCalled();
      expect(resolveAlbumUrl).toHaveBeenCalledExactlyOnceWith(query);
      expect(db.rows[0]?.upc).toBe('5059460202801');
      expect(db.rows[0]?.providerKey).toBe(providerKey);

      const repeat = await createSmartLink({
        query,
        origin: ORIGIN,
        actor: anonymous,
        store: db.store,
        resolver: build(),
        allocateCode: () => 'shouldnot',
      });
      expect(repeat.status).toBe('existing');
      expect(resolveAlbumUrl).toHaveBeenCalledTimes(1);
    }
  );

  it('creates a release link from a UPC without a catalog URL', async () => {
    const db = memory();
    const resolveAlbumUpc = vi.fn().mockResolvedValue({
      ok: true,
      value: release({
        isrc: null,
        upc: '5059460202801',
        providerKey: 'album:spotify:004cO09qifdWIKgEoJaGeV',
        providers: [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://open.spotify.com/album/004cO09qifdWIKgEoJaGeV',
          },
        ],
      }),
    });
    const resolveTrackUrl = vi.fn();
    const result = await createSmartLink({
      query: '5059460202801',
      origin: ORIGIN,
      actor: anonymous,
      store: db.store,
      resolver: {
        ...resolver({ n: 0 }),
        resolveTrackUrl,
        resolveAlbumUpc,
      },
      allocateCode: () => 'upc23456',
    });
    expect(result).toMatchObject({ status: 'created', code: 'upc23456' });
    expect(resolveTrackUrl).not.toHaveBeenCalled();
    expect(resolveAlbumUpc).toHaveBeenCalledExactlyOnceWith('5059460202801');
    expect(db.rows[0]).toMatchObject({
      upc: '5059460202801',
      isrc: null,
      providerKey: 'album:spotify:004cO09qifdWIKgEoJaGeV',
    });
  });
});
