import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const requestJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/spotify/client', () => ({ spotifyClient: { requestJson } }));

import type { DbOrTransaction } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import {
  fetchOnboardingCatalogPreview,
  savePrivateCatalog,
} from './catalog-preview.server';

const ARTIST_ID = '4Z8W4fKeB5YxbusRsdQVPb';
const album = (id: string, date: string) => ({
  id,
  name: id,
  album_type: 'single',
  release_date: date,
  images: [{ url: `https://i.scdn.co/image/${id}` }],
  external_urls: { spotify: `https://open.spotify.com/album/${id}` },
});

describe('fetchOnboardingCatalogPreview', () => {
  beforeEach(() => {
    requestJson.mockReset();
  });

  it('reads the first year from the far end of a long catalog', async () => {
    requestJson.mockImplementation(async (path: string) => {
      const query = new URL(path, 'https://api.spotify.com').searchParams;
      if (query.get('include_groups') === 'album')
        return { items: [album('a1', '2024-01-01')], total: 1 };
      return query.get('offset') === '0'
        ? { items: [album('s1', '2026-01-01')], total: 40 }
        : { items: [album('s40', '2019-03-01')], total: 40 };
    });
    const preview = await fetchOnboardingCatalogPreview(ARTIST_ID);
    expect(preview).toMatchObject({ total: 41, firstReleaseYear: 2019 });
    expect(preview?.releases.map(release => release.id)).toEqual(['s1', 'a1']);
    expect(requestJson).toHaveBeenCalledTimes(3);
  });

  it('leaves the year out, never guessed, when the far end fails', async () => {
    requestJson.mockImplementation(async (path: string) => {
      if (!path.includes('offset=0')) throw new Error('rate limited');
      return { items: [album('s1', '2026-01-01')], total: 40 };
    });
    const preview = await fetchOnboardingCatalogPreview(ARTIST_ID);
    expect(preview?.total).toBe(80);
    expect(preview).not.toHaveProperty('firstReleaseYear');
  });
});

describe('savePrivateCatalog', () => {
  /** Records every insert; `created` is what the release insert returns. */
  function recorder(created: readonly { id: string }[]) {
    const writes = new Map<unknown, unknown>();
    const conflict = vi.fn();
    const tx = {
      insert: (table: unknown) => ({
        values: (rows: unknown) => {
          writes.set(table, rows);
          return {
            onConflictDoNothing: () => {
              conflict(table);
              return {
                returning: async () =>
                  created.map(row => ({
                    ...row,
                    metadata: { spotifyId: 's1' },
                  })),
              };
            },
          };
        },
      }),
    };
    return { tx: tx as unknown as DbOrTransaction, writes, conflict };
  }
  const single = {
    id: 's1',
    title: 'Invented Moon',
    releaseType: 'single' as const,
    releaseDate: '2025-01-02',
    artworkUrl: 'https://i.scdn.co/image/s1',
    spotifyUrl: 'https://open.spotify.com/album/s1',
  };

  it('shows each new release on the public page and keeps an earlier choice', async () => {
    const { tx, writes, conflict } = recorder([{ id: 'release-1' }]);
    await savePrivateCatalog(tx, 'profile-1', ARTIST_ID, [single]);
    expect(writes.get(discogReleases)).toHaveLength(1);
    expect(writes.get(libraryAssetApprovalStatuses)).toEqual([
      {
        creatorProfileId: 'profile-1',
        assetId: 'release-1',
        itemKind: 'release',
        approvalStatus: 'approved',
        profileVisibility: 'visible',
      },
    ]);
    expect(conflict).toHaveBeenCalledWith(libraryAssetApprovalStatuses);
  });

  it('writes no visibility for releases it already saved', async () => {
    const { tx, writes } = recorder([]);
    await savePrivateCatalog(tx, 'profile-1', ARTIST_ID, [single]);
    expect(writes.has(libraryAssetApprovalStatuses)).toBe(false);
  });
});
