import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { cache, Suspense } from 'react';
import { UnpublishedEntityAlerts } from '@/components/features/alerts/UnpublishedEntityAlerts';
import { LibraryAssetShareSurface } from '@/components/features/library-asset-share/LibraryAssetShareSurface';
import { PublicPageShell } from '@/components/site/PublicPageShell';
import { resolveLibraryAssetShareByPublicSlug } from '@/lib/library/asset-share.server';
import {
  buildLibraryAssetSharePendingViewBySlug,
  buildLibraryAssetSharePublicViewBySlug,
} from '@/lib/library/asset-share-public.server';
import { merchItemPath } from '@/lib/library/item-link';
import { merchIsOpen } from '@/lib/library/merch-access.server';
import { releaseIsOpen } from '@/lib/library/release-access.server';
import {
  type AliasParams,
  aliasAttribution,
  releaseRedirect,
} from '@/lib/library/release-redirect';
import { getPublicProfileRobots } from '@/lib/profile/public-profile-indexing-policy';
import type { Artist } from '@/types/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PublicAssetPageProps {
  readonly searchParams?: Promise<AliasParams>;
  readonly params: Promise<{ handle: string; slug: string }>;
}

function toArtistFromShareView(view: {
  readonly artistName: string;
  readonly artistHandle: string;
  readonly assetId: string;
}): Artist {
  return {
    id: view.assetId,
    owner_user_id: '',
    handle: view.artistHandle,
    spotify_id: '',
    name: view.artistName,
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: new Date().toISOString(),
  };
}

// Only this legacy address honors the old grant. Recheck on every request.
// A permanent redirect would keep granting access after a privacy change.
const loadAlias = cache(async (handle: string, slug: string, tags: string) => {
  const pending = await buildLibraryAssetSharePendingViewBySlug({
    artistHandle: handle,
    shareSlug: slug,
  });
  if (pending?.itemKind === 'merch') {
    const path = merchItemPath(handle, pending.assetId);
    if (path) {
      const row = await resolveLibraryAssetShareByPublicSlug({
        artistHandle: handle,
        shareSlug: slug,
        publicOnly: false,
      });
      if (
        !row ||
        row.settings.itemKind !== 'merch' ||
        row.settings.assetId !== pending.assetId
      )
        notFound();
      const grant =
        row.settings.visibility === 'public' &&
        !row.settings.tokenRevokedAt &&
        !(await merchIsOpen(handle, pending.assetId));
      redirect(
        releaseRedirect(
          path,
          new URLSearchParams(tags),
          grant ? row.settings.accessToken : undefined
        )
      );
    }
  }
  if (pending?.itemKind !== 'release') {
    const view = await buildLibraryAssetSharePublicViewBySlug({
      artistHandle: handle,
      shareSlug: slug,
    });
    // Never render a release if the alias changed between lookups.
    if (view?.itemKind === 'release') notFound();
    return { view, pending };
  }

  if (!pending.smartLinkPath) notFound();
  const resolved = await resolveLibraryAssetShareByPublicSlug({
    artistHandle: handle,
    shareSlug: slug,
    publicOnly: false,
  });
  if (
    resolved?.settings.itemKind !== 'release' ||
    pending.assetId !== resolved.settings.assetId
  )
    notFound();
  const grant =
    resolved.settings.visibility === 'public' &&
    !resolved.settings.tokenRevokedAt &&
    !(await releaseIsOpen(pending));
  redirect(
    releaseRedirect(
      pending.smartLinkPath,
      new URLSearchParams(tags),
      grant ? resolved.settings.accessToken : undefined
    )
  );
});

export async function generateMetadata({
  params,
  searchParams,
}: PublicAssetPageProps): Promise<Metadata> {
  const { handle, slug } = await params;
  const { view, pending } = await loadAlias(
    handle,
    slug,
    aliasAttribution(await searchParams)
  );
  if (view) {
    const title = `${view.title} · ${view.artistName} · Jovie`;
    return {
      title,
      description: `Public asset page for ${view.title} by ${view.artistName}.`,
      robots: getPublicProfileRobots(handle),
      openGraph: {
        title,
        description: `Public asset page for ${view.title} by ${view.artistName}.`,
        type: 'website',
        siteName: 'Jovie',
        images: view.artworkUrl ? [{ url: view.artworkUrl }] : undefined,
      },
      twitter: {
        card: view.artworkUrl ? 'summary_large_image' : 'summary',
        title,
        description: `Public asset page for ${view.title} by ${view.artistName}.`,
        images: view.artworkUrl ? [view.artworkUrl] : undefined,
      },
    };
  }

  if (pending) {
    return {
      title: `Coming soon · ${pending.artistName} · Jovie`,
      description: `Something new from ${pending.artistName} is still in the works. Get alerts the moment it launches.`,
      robots: { index: false, follow: false },
    };
  }

  return {
    title: 'Asset not found · Jovie',
    robots: { index: false, follow: false },
  };
}

export default async function LibraryAssetPublicSharePage({
  params,
  searchParams,
}: PublicAssetPageProps) {
  const { handle, slug } = await params;
  const { view, pending } = await loadAlias(
    handle,
    slug,
    aliasAttribution(await searchParams)
  );
  if (view) {
    return (
      <PublicPageShell
        headerVariant='landing'
        logoSize='xs'
        mainClassName='bg-(--linear-bg-page)'
      >
        <LibraryAssetShareSurface view={view} />
      </PublicPageShell>
    );
  }

  // Real entity exists but is not public yet — convert 404 into alerts opt-in.
  // Secret /p/[token] links still render the full private surface.
  if (!pending) {
    notFound();
  }

  return (
    <Suspense fallback={null}>
      <UnpublishedEntityAlerts
        artist={toArtistFromShareView(pending)}
        entityTitle={pending.title}
      />
    </Suspense>
  );
}
