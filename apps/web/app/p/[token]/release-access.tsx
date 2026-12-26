import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getPrivateAssetSharePageData } from '@/app/p/[token]/private-asset-share-page-data';
import { LibraryAssetShareSurface } from '@/components/features/library-asset-share/LibraryAssetShareSurface';
import { ClientProviders } from '@/components/providers/ClientProviders';
import { findRedirectByOldSlug } from '@/lib/discography/slug';
import { merchItemPath, resolveItemLink } from '@/lib/library/item-link';
import { merchIsOpen } from '@/lib/library/merch-access.server';
import {
  privateTrackView,
  releaseIsOpen,
} from '@/lib/library/release-access.server';
import { releaseRedirect } from '@/lib/library/release-redirect';
import { readPublicCreatorVisibilityByUsername } from '@/lib/profile/public-creator-visibility.server';

export const metadata = {
  title: 'Shared release',
  robots: { index: false, follow: false },
};

export default async function ReleaseAccess({
  params,
}: {
  readonly params: Promise<{ segments: string[] }>;
}) {
  const { segments } = await params;
  const [artist, slug, track] = segments;
  const path = '/' + segments.join('/');
  const request = await headers();
  const key = request.get('x-release-key');
  if (!key || !resolveItemLink(path)) notFound();
  const query = new URLSearchParams(request.get('x-release-attribution') ?? '');
  const data = await getPrivateAssetSharePageData(key);
  if (data.status === 'rate_limited') notFound();
  if (
    slug === 'merch' &&
    track &&
    data.status === 'ready' &&
    data.view.itemKind === 'merch'
  ) {
    if (
      path !== merchItemPath(data.view.artistHandle, data.view.assetId) ||
      (await merchIsOpen(artist, data.view.assetId))
    )
      redirect(releaseRedirect(path, query));
    return (
      <ClientProviders forceSignedOutDefaults skipCoreProviders>
        <LibraryAssetShareSurface
          view={{ ...data.view, visibility: 'private', smartLinkPath: null }}
        />
      </ClientProviders>
    );
  }
  const view =
    data.status === 'ready' && data.view.itemKind === 'release'
      ? data.view
      : null;
  if (!view || view.smartLinkPath !== '/' + artist + '/' + slug) {
    const creator = await readPublicCreatorVisibilityByUsername(artist);
    const moved = creator && (await findRedirectByOldSlug(creator.id, slug));
    if (moved?.type === 'release' && moved.currentSlug !== slug) {
      const next =
        '/' + artist + '/' + moved.currentSlug + (track ? '/' + track : '');
      if (
        resolveItemLink(next) &&
        view?.smartLinkPath === '/' + artist + '/' + moved.currentSlug
      )
        redirect(releaseRedirect(next, query, key));
    }
    redirect(releaseRedirect(path, query));
  }
  if (await releaseIsOpen(view)) redirect(releaseRedirect(path, query));
  const content = track ? await privateTrackView(view, track) : view;
  if (!content) notFound();
  return (
    <ClientProviders forceSignedOutDefaults skipCoreProviders>
      <LibraryAssetShareSurface
        view={{ ...content, visibility: 'private', smartLinkPath: null }}
      />
    </ClientProviders>
  );
}
