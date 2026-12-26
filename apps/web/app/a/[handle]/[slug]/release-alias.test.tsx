import { expect, it, vi } from 'vitest';
import Page, { generateMetadata } from './page';

const state = vi.hoisted(() => ({
  open: false,
  merch: false,
  assetId: 'id',
  visibility: 'private',
  revoked: false,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw Error('404');
  },
  redirect: (path: string) => {
    throw Error('307 ' + path);
  },
}));
vi.mock('@/components/features/alerts/UnpublishedEntityAlerts', () => ({
  UnpublishedEntityAlerts: () => null,
}));
vi.mock(
  '@/components/features/library-asset-share/LibraryAssetShareSurface',
  () => ({ LibraryAssetShareSurface: () => null })
);
vi.mock('@/components/site/PublicPageShell', () => ({
  PublicPageShell: () => null,
}));
vi.mock('@/lib/library/release-access.server', () => ({
  releaseIsOpen: () => state.open,
}));
vi.mock('@/lib/library/asset-share.server', () => ({
  resolveLibraryAssetShareByPublicSlug: async () => ({
    settings: {
      itemKind: state.merch ? 'merch' : 'release',
      assetId: state.assetId,
      visibility: state.visibility,
      tokenRevokedAt: state.revoked ? '2026-01-01' : null,
      accessToken: 'fixture',
    },
  }),
}));
vi.mock('@/lib/library/asset-share-public.server', () => ({
  buildLibraryAssetSharePendingViewBySlug: async () => ({
    itemKind: state.merch ? 'merch' : 'release',
    assetId: state.merch ? state.assetId : 'id',
    smartLinkPath: '/finch/song',
  }),
  buildLibraryAssetSharePublicViewBySlug: () => {
    throw Error('must redirect before rendering');
  },
}));
it.each([
  [true, 'public', false, ''],
  [false, 'public', false, '?key=fixture'],
  [false, 'public', true, ''],
  [false, 'private', false, ''],
  [true, 'private', false, ''],
] as const)(
  'legacy alias with open=%s grant=%s revoked=%s redirects temporarily',
  async (open, visibility, revoked, suffix) => {
    Object.assign(state, { open, visibility, revoked, assetId: 'id' });
    const params = Promise.resolve({ handle: 'finch', slug: 'old' });
    for (const handler of [Page, generateMetadata])
      await expect(handler({ params })).rejects.toEqual(
        Error('307 /finch/song' + suffix)
      );
  }
);

it('rejects a public grant for a different release if the alias changes during the request', async () => {
  Object.assign(state, {
    open: false,
    merch: false,
    visibility: 'public',
    revoked: false,
    assetId: 'other',
  });
  const params = Promise.resolve({ handle: 'finch', slug: 'old' });
  for (const handler of [Page, generateMetadata]) {
    await expect(handler({ params })).rejects.toEqual(Error('404'));
  }
});

vi.mock('@/lib/library/merch-access.server', () => ({
  merchIsOpen: () => state.open,
}));
it.each([
  [true, 'public', false, ''],
  [false, 'private', false, ''],
  [false, 'public', true, ''],
  [false, 'public', false, '?key=fixture'],
] as const)(
  'merch legacy alias open=%s visibility=%s disabled=%s',
  async (open, visibility, revoked, suffix) => {
    const id = '11111111-1111-4111-8111-111111111111';
    Object.assign(state, {
      merch: true,
      assetId: 'merch-' + id,
      open,
      visibility,
      revoked,
    });
    try {
      await expect(
        Page({
          params: Promise.resolve({ handle: 'finch', slug: 'old' }),
          searchParams: Promise.resolve({ utm_source: 'poster', key: 'wrong' }),
        })
      ).rejects.toThrow(
        new Error(
          '307 /finch/merch/' +
            id +
            '?utm_source=poster' +
            suffix.replace('?', '&')
        )
      );
    } finally {
      state.merch = false;
      state.assetId = 'id';
    }
  }
);
