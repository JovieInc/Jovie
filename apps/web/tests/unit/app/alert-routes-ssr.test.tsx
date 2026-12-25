// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import SmartLinkPage from '@/app/[username]/[slug]/page';
import AlertsPage from '@/app/[username]/alerts/page';
import AssetPage from '@/app/a/[handle]/[slug]/page';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/library/asset-share-public.server', () => ({
  buildLibraryAssetSharePublicViewBySlug: async () => null,
  buildLibraryAssetSharePendingViewBySlug: async () => ({
    artistHandle: 'artist',
    artistName: 'Artist',
    assetId: 'asset',
    title: 'Coming soon',
  }),
}));
vi.mock('@/app/[username]/_lib/public-profile-loader', () => ({
  getProfileAndLinks: async () => ({
    profile: { id: 'creator', username: 'artist', display_name: 'Artist' },
    creatorIsPro: false,
  }),
}));
vi.mock('@/lib/profile/opaque-internal-profile-handle.server', () => ({
  resolveOpaqueInternalProfileUsername: async () => ({ action: 'allow' }),
}));
vi.mock('@/app/[username]/[slug]/_lib/data', () => ({
  getCreatorByUsername: async () => ({
    id: 'creator',
    usernameNormalized: 'artist',
    displayName: 'Artist',
  }),
  getContentBySlug: async () => null,
  getUnpublishedReleasePresence: async () => ({ title: 'Coming soon' }),
}));
vi.mock('@/lib/discography/slug', () => ({
  findRedirectByOldSlug: async () => null,
}));

const params = Promise.resolve({
  username: 'artist',
  handle: 'artist',
  slug: 'coming-soon',
});

it.each([
  ['/a/[handle]/[slug]', AssetPage],
  ['/[username]/[slug]', SmartLinkPage],
  ['/[username]/alerts', AlertsPage],
] as const)('server renders the alerts form on %s', async (_, page) => {
  // Suspense can turn a thrown hook into a fallback without throwing here.
  const html = renderToString(await page({ params }));
  expect(html).not.toContain('No QueryClient set');
  expect(html).toContain('<form');
});
