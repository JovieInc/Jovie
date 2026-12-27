'use client';

import { useMemo } from 'react';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import { buildReleaseShareContext } from '@/lib/share/context';
import {
  type PartialUTMParams,
  resolveSmartLinkOutboundUtmParams,
} from '@/lib/utm';

export function resolveReleaseUtmParams(
  defaultParams: PartialUTMParams
): PartialUTMParams {
  if (globalThis.window === undefined) {
    return defaultParams;
  }

  return resolveSmartLinkOutboundUtmParams(
    new URLSearchParams(globalThis.location.search),
    defaultParams
  );
}

export function getReleaseSharePathname(
  artistHandle: string | null,
  shareSlug: string
): string | undefined {
  if (artistHandle) {
    return `/${artistHandle}/${shareSlug}`;
  }

  if (shareSlug === 'release') {
    return undefined;
  }

  return `/r/${shareSlug}`;
}

export function createReleaseShareContext({
  artistHandle,
  artistName,
  releaseTitle,
  artworkUrl,
  shareSlug,
  sharePathname,
}: Readonly<{
  artistHandle: string | null;
  artistName: string;
  releaseTitle: string;
  artworkUrl: string | null;
  shareSlug: string;
  sharePathname: string | undefined;
}>) {
  return buildReleaseShareContext({
    username: artistHandle ?? 'release',
    slug: shareSlug,
    title: releaseTitle,
    artistName,
    artworkUrl,
    pathname: sharePathname,
    storyQueryParams: artistHandle
      ? undefined
      : {
          slug: shareSlug,
          title: releaseTitle,
          artistName,
          pathname: sharePathname ?? `/r/${shareSlug}`,
          artworkUrl,
        },
  });
}

/** Where a release page is shared and reported from. */
export function useReleaseShare({
  release: { title, artworkUrl },
  artist: { name, handle },
  primaryArtists,
  parentRelease,
  smartLinkSlug,
}: Readonly<{
  release: { readonly title: string; readonly artworkUrl: string | null };
  artist: { readonly name: string; readonly handle: string | null };
  primaryArtists?: readonly { readonly name: string }[];
  parentRelease: { readonly url: string } | null;
  smartLinkSlug?: string | null;
}>) {
  const artistName =
    formatReleaseArtistLine(
      (primaryArtists ?? []).map(entry => entry.name),
      name
    ) ?? name;
  const shareSlug = smartLinkSlug ?? 'release';
  const sharePathname = getReleaseSharePathname(handle, shareSlug);
  const shareContext = useMemo(
    () =>
      createReleaseShareContext({
        artistHandle: handle,
        artistName,
        releaseTitle: title,
        artworkUrl,
        shareSlug,
        sharePathname,
      }),
    [handle, artistName, artworkUrl, title, sharePathname, shareSlug]
  );
  return {
    reportAt: parentRelease
      ? `${parentRelease.url}/${shareSlug}`
      : sharePathname,
    shareContext,
  };
}
