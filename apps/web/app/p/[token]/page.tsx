import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { LibraryAssetShareSurface } from '@/components/features/library-asset-share/LibraryAssetShareSurface';
import { PublicPageShell } from '@/components/site/PublicPageShell';
import { merchItemPath } from '@/lib/library/item-link';
import { merchIsOpen } from '@/lib/library/merch-access.server';
import { releaseIsOpen } from '@/lib/library/release-access.server';
import {
  type AliasParams,
  aliasAttribution,
  releaseRedirect,
} from '@/lib/library/release-redirect';
import { getPrivateAssetSharePageData } from './private-asset-share-page-data';
import ReleaseAccess, { metadata as accessMetadata } from './release-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PrivateAssetPageProps {
  readonly searchParams?: Promise<AliasParams>;
  readonly params: Promise<{ token: string }>;
}

const UNAVAILABLE_METADATA = {
  title: 'Asset not found · Jovie',
  robots: { index: false, follow: false },
} satisfies Metadata;

export async function generateMetadata({
  params,
}: PrivateAssetPageProps): Promise<Metadata> {
  const { token } = await params;
  if (token === 'release-access') return accessMetadata;
  const data = await getPrivateAssetSharePageData(token);

  if (data.status !== 'ready') {
    return UNAVAILABLE_METADATA;
  }

  const { view } = data;
  if (view.itemKind === 'release' || view.itemKind === 'merch')
    return UNAVAILABLE_METADATA;
  const title = `${view.title} · ${view.artistName} · Jovie`;

  return {
    title,
    description: `Shared asset from ${view.artistName} on Jovie.`,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description: `Shared asset from ${view.artistName} on Jovie.`,
      type: 'website',
      siteName: 'Jovie',
      images: view.artworkUrl ? [{ url: view.artworkUrl }] : undefined,
    },
    twitter: {
      card: view.artworkUrl ? 'summary_large_image' : 'summary',
      title,
      description: `Shared asset from ${view.artistName} on Jovie.`,
      images: view.artworkUrl ? [view.artworkUrl] : undefined,
    },
  };
}

export default async function LibraryAssetPrivateSharePage({
  params,
  searchParams,
}: PrivateAssetPageProps) {
  const { token } = await params;
  if (token === 'release-access') {
    const path = (await headers()).get('x-release-path');
    if (!path) notFound();
    return ReleaseAccess({
      params: Promise.resolve({ segments: path.slice(1).split('/') }),
    });
  }
  const data = await getPrivateAssetSharePageData(token);

  if (data.status !== 'ready') {
    notFound();
  }

  const { view } = data;
  if (view.itemKind === 'merch') {
    const path = merchItemPath(view.artistHandle, view.assetId);
    if (path)
      redirect(
        releaseRedirect(
          path,
          new URLSearchParams(aliasAttribution(await searchParams)),
          (await merchIsOpen(view.artistHandle, view.assetId))
            ? undefined
            : token
        )
      );
  }
  if (view.itemKind === 'release') {
    if (!view.smartLinkPath) notFound();
    redirect(
      releaseRedirect(
        view.smartLinkPath,
        new URLSearchParams(aliasAttribution(await searchParams)),
        (await releaseIsOpen(view)) ? undefined : token
      )
    );
  }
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
