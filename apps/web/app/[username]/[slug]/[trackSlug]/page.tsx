/**
 * Track Deep Link Page (/{username}/{releaseSlug}/{trackSlug})
 *
 * Public-facing page for individual tracks, nested under their parent release.
 * Shows track artwork, title, "from [Release Name]" link, and streaming buttons.
 *
 * When a `?dsp=` query param is present, redirects directly to that provider.
 */

import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { PreferredDspRedirect } from '@/app/[username]/[slug]/PreferredDspRedirect';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { BASE_URL } from '@/constants/app';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { buildBreadcrumbObject } from '@/lib/constants/schemas';
import { getProviderConfidence } from '@/lib/discography/audio-qa';
import {
  PRIMARY_PROVIDER_KEYS,
  PROVIDER_CONFIG,
} from '@/lib/discography/config';
import { applyPlaylistContext } from '@/lib/discography/playlist-context';
import { resolveSmartLinkArtistByline } from '@/lib/discography/release-credits';
import type { ProviderKey } from '@/lib/discography/types';
import { getArtistEntitySameAs } from '@/lib/entity/queries';
import { getListenPlaylistContext } from '@/lib/profile/featured-playlist-fallback-data';
import {
  canonicalizeReleaseArtistCredits,
  canonicalizeReleaseCreditGroups,
  opaqueInternalProfileRedirectPath,
} from '@/lib/profile/opaque-internal-profile-handle';
import { resolveOpaqueInternalProfileUsername } from '@/lib/profile/opaque-internal-profile-handle.server';
import { getPublicProfileRobots } from '@/lib/profile/public-profile-indexing-policy';
import { isRenderFixtureEnabled } from '@/lib/render-fixture-policy';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import { generateMusicStructuredData } from '@/lib/seo/structured-data';
import { toISOStringOrNull } from '@/lib/utils/date';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';
import {
  getContentBySlug,
  getCreatorByUsername,
  getCreatorPlan,
  getFeaturedTrackStaticParams,
  getTrackBySlugInRelease,
} from '../_lib/data';
import { resolveMovedTrackPath } from '../_lib/moved-track-path';
import {
  SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR,
  SCREEN_CERT_SMARTLINK_RELEASE_CONTENT,
  SCREEN_CERT_SMARTLINK_RELEASE_SLUG,
  SCREEN_CERT_SMARTLINK_TRACK_CONTENT,
  SCREEN_CERT_SMARTLINK_TRACK_SLUG,
  SCREEN_CERT_SMARTLINK_USERNAME,
} from '../_lib/screen-cert-fixture';

export const revalidate = 300;

/**
 * True only for the reserved screen-certification fixture handle, and only
 * when the shared render-fixture gate admits it (never on a real production
 * deployment — see `_lib/screen-cert-fixture.ts`).
 */
function isScreenCertSmartLinkFixtureRequest(
  normalizedUsername: string
): boolean {
  return (
    normalizedUsername === SCREEN_CERT_SMARTLINK_USERNAME &&
    isRenderFixtureEnabled()
  );
}

export async function generateStaticParams() {
  return await getFeaturedTrackStaticParams();
}

interface PageProps {
  readonly params: Promise<{
    username: string;
    slug: string;
    trackSlug: string;
  }>;
}

/** 308 an old track URL (legacy `-N` release or track slug) to its new one. */
async function redirectIfTrackMoved(
  isFixtureRequest: boolean,
  input: Parameters<typeof resolveMovedTrackPath>[0]
): Promise<void> {
  if (isFixtureRequest) return;
  const moved = await resolveMovedTrackPath(input);
  if (moved) permanentRedirect(moved);
}

async function guardUnreleasedContent(
  track: { releaseDate: Date | null },
  creatorId: string
): Promise<void> {
  const isUnreleased =
    track.releaseDate && new Date(track.releaseDate) > new Date();
  if (isUnreleased) {
    const creatorPlan = await getCreatorPlan(creatorId);
    if (!creatorPlan.canAccessFutureReleases) {
      notFound();
    }
  }
}

export default async function TrackDeepLinkPage({
  params,
}: Readonly<PageProps>) {
  const { username, slug, trackSlug } = await params;

  if (!username || !slug || !trackSlug) {
    notFound();
  }

  const normalizedUsername = username.toLowerCase();
  const opaqueDecision =
    await resolveOpaqueInternalProfileUsername(normalizedUsername);
  if (opaqueDecision.action === 'not_found') {
    notFound();
  }
  if (opaqueDecision.action === 'redirect') {
    permanentRedirect(
      opaqueInternalProfileRedirectPath(opaqueDecision, `${slug}/${trackSlug}`)
    );
  }

  const isFixtureRequest =
    isScreenCertSmartLinkFixtureRequest(normalizedUsername);
  if (
    isFixtureRequest &&
    (slug !== SCREEN_CERT_SMARTLINK_RELEASE_SLUG ||
      trackSlug !== SCREEN_CERT_SMARTLINK_TRACK_SLUG)
  ) {
    notFound();
  }

  const creator = isFixtureRequest
    ? SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR
    : await getCreatorByUsername(normalizedUsername);
  if (!creator) {
    notFound();
  }

  // Resolve the parent release by slug
  const releaseContent = isFixtureRequest
    ? SCREEN_CERT_SMARTLINK_RELEASE_CONTENT
    : await getContentBySlug(creator.id, slug);
  if (releaseContent?.type !== 'release') {
    await redirectIfTrackMoved(isFixtureRequest, {
      creatorId: creator.id,
      handle: creator.usernameNormalized,
      releaseSlug: slug,
      trackSlug,
      releaseId: null,
    });
    notFound();
  }

  // Resolve the track within this specific release
  const track = isFixtureRequest
    ? SCREEN_CERT_SMARTLINK_TRACK_CONTENT
    : await getTrackBySlugInRelease(releaseContent.id, trackSlug);
  if (!track) {
    await redirectIfTrackMoved(isFixtureRequest, {
      creatorId: creator.id,
      handle: creator.usernameNormalized,
      releaseSlug: slug,
      trackSlug,
      releaseId: releaseContent.id,
    });
    notFound();
  }

  await guardUnreleasedContent(track, creator.id);

  const effectiveProviderLinks = track.providerLinks;
  const listenPlaylistContext = getListenPlaylistContext(creator.settings);

  // Build provider data in the same primary-first order as the release page
  const primaryProviders = PRIMARY_PROVIDER_KEYS.map(key => {
    const link = effectiveProviderLinks.find(l => l.providerId === key);
    return {
      key,
      label: PROVIDER_CONFIG[key].label,
      accent: PROVIDER_CONFIG[key].accent,
      url: applyPlaylistContext(key, link?.url, listenPlaylistContext),
      confidence: link ? getProviderConfidence(link) : 'unknown',
    };
  }).filter(p => p.url);

  const secondaryProviders = (Object.keys(PROVIDER_CONFIG) as ProviderKey[])
    .filter(key => !PRIMARY_PROVIDER_KEYS.includes(key))
    .map(key => {
      const link = effectiveProviderLinks.find(l => l.providerId === key);
      return {
        key,
        label: PROVIDER_CONFIG[key].label,
        accent: PROVIDER_CONFIG[key].accent,
        url: applyPlaylistContext(key, link?.url, listenPlaylistContext),
        confidence: link ? getProviderConfidence(link) : 'unknown',
      };
    })
    .filter(p => p.url);

  const allProviders = [...primaryProviders, ...secondaryProviders];
  const ownerName = creator.displayName ?? creator.username;
  const artistByline = resolveSmartLinkArtistByline({
    primaryArtists: track.primaryArtists,
    ownerName,
    ownerHandle: creator.usernameNormalized,
  });
  const artistName = artistByline.text;
  const primaryArtistIds = new Set(
    (track.primaryArtists ?? []).map(entry => entry.artistId)
  );
  const owner = { name: ownerName, handle: creator.usernameNormalized };
  const featuredArtists = canonicalizeReleaseArtistCredits(
    track.credits
      ?.find(group => group.role === 'featured_artist')
      ?.entries.filter(entry => !primaryArtistIds.has(entry.artistId))
      .map(entry => ({ name: entry.name, handle: entry.handle })) ?? [],
    owner
  );
  const trackUrl = `${BASE_URL}/${creator.usernameNormalized}/${slug}/${trackSlug}`;
  const releaseUrl = `${BASE_URL}/${creator.usernameNormalized}/${slug}`;
  const isUnreleased =
    track.releaseDate && new Date(track.releaseDate) > new Date();

  const artistSameAs = await getArtistEntitySameAs(creator.id, {
    musicbrainzId: creator.musicbrainzId,
    spotifyUrl: creator.spotifyUrl,
    appleMusicUrl: creator.appleMusicUrl,
    youtubeUrl: creator.youtubeUrl,
  }).catch(() => [] as string[]);

  // Reuse shared structured data generator with track-specific fields
  const structuredData = generateMusicStructuredData(
    {
      type: 'track',
      title: track.title,
      slug: `${slug}/${trackSlug}`,
      artworkUrl: track.artworkUrl,
      releaseDate: track.releaseDate,
      providerLinks: effectiveProviderLinks,
      primaryArtists: track.primaryArtists,
      durationMs: track.durationMs,
      isrc: track.isrc,
      trackNumber: track.trackNumber,
      inAlbum: {
        title: releaseContent.title,
        url: releaseUrl,
        id: `${releaseUrl}#release`,
      },
    },
    { ...creator, artistSameAs }
  );

  // Add the deeper breadcrumb (4 levels instead of 3)
  const graph = structuredData['@graph'];
  const bcIndex = graph.findIndex(s => s['@type'] === 'BreadcrumbList');
  if (bcIndex >= 0) {
    graph[bcIndex] = buildBreadcrumbObject([
      { name: 'Home', url: BASE_URL },
      { name: artistName, url: `${BASE_URL}/${creator.usernameNormalized}` },
      { name: releaseContent.title, url: releaseUrl },
      { name: track.title, url: trackUrl },
    ]);
  }

  return (
    <>
      <script type='application/ld+json'>
        {safeJsonLdStringify(structuredData)}
      </script>

      {!isUnreleased && (
        <PreferredDspRedirect
          providerLinks={track.providerLinks.map(link => ({
            ...link,
            url:
              applyPlaylistContext(
                link.providerId,
                link.url,
                listenPlaylistContext
              ) ?? link.url,
          }))}
          artistHandle={creator.usernameNormalized}
          tracking={{
            contentType: 'track',
            contentId: track.id,
            smartLinkSlug: trackSlug,
          }}
        />
      )}

      <ReleaseLandingPage
        release={{
          title: track.title,
          artworkUrl: track.artworkUrl,
          releaseDate: toISOStringOrNull(track.releaseDate),
        }}
        artist={{
          name: ownerName,
          handle: creator.usernameNormalized,
          avatarUrl: creator.avatarUrl,
        }}
        primaryArtists={artistByline.entries}
        featuredArtists={featuredArtists}
        credits={canonicalizeReleaseCreditGroups(track.credits, owner)}
        providers={allProviders}
        tracking={{
          contentType: 'track',
          contentId: track.id,
          smartLinkSlug: trackSlug,
        }}
        parentRelease={{
          title: releaseContent.title,
          url: `/${creator.usernameNormalized}/${slug}`,
        }}
        claimBanner={
          creator.isClaimed
            ? null
            : {
                profileId: creator.id,
                username: creator.usernameNormalized,
              }
        }
      />
    </>
  );
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { username, slug, trackSlug } = await params;

  if (!username || !slug || !trackSlug) {
    return NOT_FOUND_METADATA;
  }

  const normalizedUsername = username.toLowerCase();
  const opaqueDecision =
    await resolveOpaqueInternalProfileUsername(normalizedUsername);
  if (opaqueDecision.action === 'not_found') {
    return { title: 'Not Found', robots: { index: false, follow: false } };
  }
  if (opaqueDecision.action === 'redirect') {
    permanentRedirect(
      opaqueInternalProfileRedirectPath(opaqueDecision, `${slug}/${trackSlug}`)
    );
  }

  const creator = await getCreatorByUsername(normalizedUsername);
  if (!creator) {
    return NOT_FOUND_METADATA;
  }

  const releaseContent = await getContentBySlug(creator.id, slug);
  if (releaseContent?.type !== 'release') {
    return NOT_FOUND_METADATA;
  }

  const track = await getTrackBySlugInRelease(releaseContent.id, trackSlug);
  if (!track) {
    return NOT_FOUND_METADATA;
  }

  // Mirror the unreleased guard from the page component (cache() means no extra DB cost)
  const isUnreleased =
    track.releaseDate && new Date(track.releaseDate) > new Date();
  if (isUnreleased) {
    const creatorPlan = await getCreatorPlan(creator.id);
    if (!creatorPlan.canAccessFutureReleases) {
      return NOT_FOUND_METADATA;
    }
  }

  const artistName = resolveSmartLinkArtistByline({
    primaryArtists: track.primaryArtists,
    ownerName: creator.displayName ?? creator.username,
    ownerHandle: creator.usernameNormalized,
  }).text;
  const canonicalUrl = `${BASE_URL}/${creator.usernameNormalized}/${slug}/${trackSlug}`;

  const title = `${track.title} by ${artistName}`;
  const description = `Listen to "${track.title}" by ${artistName} from "${releaseContent.title}" on your favorite streaming platform.`;

  const defaultImage = `${BASE_URL}/og/default.png`;
  const ogImageUrl = track.artworkUrl ?? defaultImage;

  const keywords = [
    track.title,
    artistName,
    `${artistName} ${track.title}`,
    `${track.title} lyrics`,
    `${track.title} stream`,
    `${artistName} music`,
    'stream music',
    'music links',
  ];

  const trackDurationMs = track.durationMs ?? null;

  return {
    title,
    description,
    keywords,
    authors: [{ name: artistName }],
    creator: artistName,
    metadataBase: new URL(BASE_URL),
    alternates: { canonical: canonicalUrl },
    robots: getPublicProfileRobots(
      creator.usernameNormalized,
      creator.displayName
    ),
    openGraph: {
      type: 'music.song',
      title,
      description,
      url: canonicalUrl,
      siteName: 'Jovie',
      locale: 'en_US',
      images: ogImageUrl ? [{ url: ogImageUrl }] : [],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      creator: COMPANY_IDENTITY.xHandle,
      site: COMPANY_IDENTITY.xHandle,
      images: ogImageUrl ? [{ url: ogImageUrl }] : [],
    },
    other: {
      'music:musician': `${BASE_URL}/${creator.usernameNormalized}`,
      'music:album': `${BASE_URL}/${creator.usernameNormalized}/${slug}`,
      ...(trackDurationMs &&
        trackDurationMs > 0 && {
          'music:duration': String(Math.floor(trackDurationMs / 1000)),
        }),
    },
  };
}
