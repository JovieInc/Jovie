import { expect, it, vi } from 'vitest';
import Page, { generateMetadata } from './page';

const state = vi.hoisted(() => ({
  open: false,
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
      itemKind: 'release',
      assetId: 'id',
      visibility: state.visibility,
      tokenRevokedAt: state.revoked ? '2026-01-01' : null,
      accessToken: 'fixture',
    },
  }),
}));
vi.mock('@/lib/library/asset-share-public.server', () => ({
  buildLibraryAssetSharePendingViewBySlug: async () => ({
    itemKind: 'release',
    assetId: 'id',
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
    Object.assign(state, { open, visibility, revoked });
    const params = Promise.resolve({ handle: 'finch', slug: 'old' });
    for (const handler of [Page, generateMetadata])
      await expect(handler({ params })).rejects.toEqual(
        Error('307 /finch/song' + suffix)
      );
  }
);
