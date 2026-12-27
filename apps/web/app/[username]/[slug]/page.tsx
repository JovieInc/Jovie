/**
 * Content Smart Link Landing Page (/{username}/{slug})
 *
 * Public-facing page that shows release or track artwork, title, and streaming
 * platform buttons. This is the new short URL format.
 *
 * When a `?dsp=` query param is present, redirects directly to that provider.
 */

import { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import type React from 'react';
import { cache, Suspense } from 'react';
import { renderPublicNotFoundResponse } from '@/app/[username]/_lib/public-not-found-response';
import { creatorToArtist } from '@/app/[username]/[slug]/_lib/creator-to-artist';
import { PreferredDspRedirect } from '@/app/[username]/[slug]/PreferredDspRedirect';
import { PreserveSearchRedirect } from '@/app/[username]/[slug]/PreserveSearchRedirect';
import {
  type FeaturedArtist,
  ReleaseLandingPage,
} from '@/app/r/[slug]/ReleaseLandingPage';
import {
  UnpublishedEntityAlerts,
  UnpublishedEntityAlertsFallback,
} from '@/components/features/alerts/UnpublishedEntityAlerts';
import { BASE_URL } from '@/constants/app';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import {
  MysteryReleasePage,
  ScheduledReleasePage,
  UnreleasedReleaseHero,
  VideoReleasePage,
} from '@/features/release';
import { getReturningFanState } from '@/lib/analytics/returning-fan.server';
import { getProviderConfidence } from '@/lib/discography/audio-qa';
import {
  PRIMARY_PROVIDER_KEYS,
  PROVIDER_CONFIG,
} from '@/lib/discography/config';
import { applyPlaylistContext } from '@/lib/discography/playlist-context';
import { resolveSmartLinkArtistByline } from '@/lib/discography/release-credits';
import { determineReleasePhase } from '@/lib/discography/release-phase';
import { releaseZone } from '@/lib/discography/release-time';
import { findRedirectByOldSlug } from '@/lib/discography/slug';
import type { MusicVideoMetadata, ProviderKey } from '@/lib/discography/types';
import { isVideoProviderKey } from '@/lib/discography/video-providers';
import { getCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { getArtistEntitySameAs } from '@/lib/entity/queries';
import { getListenPlaylistContext } from '@/lib/profile/featured-playlist-fallback-data';
import {
  canonicalizeReleaseArtistCredits,
  canonicalizeReleaseCreditGroups,
  opaqueInternalProfileRedirectPath,
} from '@/lib/profile/opaque-internal-profile-handle';
import { resolveOpaqueInternalProfileUsername } from '@/lib/profile/opaque-internal-profile-handle.server';
import { getPublicProfileRobots } from '@/lib/profile/public-profile-indexing-policy';
import { isSignupCountdown } from '@/lib/profile/signup-countdown';
import { isRenderFixtureEnabled } from '@/lib/render-fixture-policy';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';
import {
  buildOgImageMetadata,
  RELEASE_OG_ALT,
} from '@/lib/share/og-image-metadata';
import { toDateOnlySafe, toISOStringOrNull } from '@/lib/utils/date';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';
import {
  checkPromoDownloads,
  getContentBySlug,
  getCreatorByUsername,
  getFeaturedSmartLinkStaticParams,
  getReleaseTrackList,
  getUnpublishedReleasePresence,
} from './_lib/data';
import {
  SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR,
  SCREEN_CERT_SMARTLINK_RELEASE_CONTENT,
  SCREEN_CERT_SMARTLINK_RELEASE_SLUG,
  SCREEN_CERT_SMARTLINK_USERNAME,
} from './_lib/screen-cert-fixture';
import { getSignupWalkCountdown } from './_lib/signup-countdown';
import { generateMusicStructuredData } from './_lib/structured-data';

/**
 * True only for the reserved screen-certification fixture handle, and only
 * when the shared render-fixture gate admits it (never on a real production
 * deployment — see `screen-cert-fixture.ts`). Callers still must fetch by the
 * exact registered fixture slug; all other slugs still return a 404.
 */
function isScreenCertSmartLinkFixtureRequest(
  normalizedUsername: string
): boolean {
  return (
    normalizedUsername === SCREEN_CERT_SMARTLINK_USERNAME &&
    isRenderFixtureEnabled()
  );
}

// Use ISR with 5-minute revalidation for smart link pages
export const revalidate = 300;

export async function generateStaticParams() {
  return await getFeaturedSmartLinkStaticParams();
}

interface PageProps {
  readonly params: Promise<{ username: string; slug: string }>;
}

type Creator = NonNullable<Awaited<ReturnType<typeof getCreatorByUsername>>>;
type Content = NonNullable<Awaited<ReturnType<typeof getContentBySlug>>>;

const getSmartLinkContent = cache(async (creatorId: string, slug: string) => {
  const content = await getContentBySlug(creatorId, slug);
  if (content?.type !== 'track' || !content.releaseSlug) {
    return { content, releaseAliasSlug: null };
  }
  // A proven release alias owns the short URL before a nested track fallback.
  const redirect = await findRedirectByOldSlug(creatorId, slug);
  const releaseAliasSlug =
    redirect?.type === 'release' && redirect.currentSlug !== slug
      ? redirect.currentSlug
      : null;
  return { content, releaseAliasSlug };
});

function directCountdown(handle: string, slug: string) {
  return isSignupCountdown(handle, slug)
    ? getSignupWalkCountdown(handle, slug)
    : null;
}

export default async function ContentSmartLinkPage({
  params,
}: Readonly<PageProps>) {
  const { username, slug } = await params;

  if (!username || !slug) {
    return renderPublicNotFoundResponse();
  }

  const normalizedUsername = username.toLowerCase();
  const opaqueDecision =
    await resolveOpaqueInternalProfileUsername(normalizedUsername);
  if (opaqueDecision.action === 'not_found') {
    return renderPublicNotFoundResponse();
  }
  if (opaqueDecision.action === 'redirect') {
    permanentRedirect(opaqueInternalProfileRedirectPath(opaqueDecision, slug));
  }

  const isFixtureRequest =
    isScreenCertSmartLinkFixtureRequest(normalizedUsername);
  if (isFixtureRequest && slug !== SCREEN_CERT_SMARTLINK_RELEASE_SLUG) {
    return renderPublicNotFoundResponse();
  }

  const ordinary = isFixtureRequest
    ? SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR
    : await getCreatorByUsername(normalizedUsername);
  const walk = ordinary
    ? null
    : await directCountdown(normalizedUsername, slug);
  const creator = ordinary ?? walk?.creator;
  if (!creator) {
    return renderPublicNotFoundResponse();
  }

  const { content, releaseAliasSlug } = isFixtureRequest
    ? { content: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT, releaseAliasSlug: null }
    : walk
      ? { content: walk.content, releaseAliasSlug: null }
      : await getSmartLinkContent(creator.id, slug);
  if (!content) {
    const redirect = await findRedirectByOldSlug(creator.id, slug);
    if (redirect) {
      permanentRedirect(
        `/${creator.usernameNormalized}/${redirect.currentSlug}`
      );
    }
    // Real-but-unpublished entity → alerts opt-in instead of 404 (JOV-3682).
    const unpublished = await getUnpublishedReleasePresence(creator.id, slug);
    if (!unpublished) {
      return renderPublicNotFoundResponse();
    }
    return (
      <Suspense fallback={<UnpublishedEntityAlertsFallback />}>
        <UnpublishedEntityAlerts artist={creatorToArtist(creator)} />
      </Suspense>
    );
  }

  // This route is on-demand ISR (`generateStaticParams` + `revalidate`), so
  // reading `searchParams` here throws DYNAMIC_SERVER_USAGE and the visitor
  // gets a 500. The client hop carries the query string instead.
  if (content.type === 'track' && content.releaseSlug) {
    const landingSlug =
      releaseAliasSlug ?? `${content.releaseSlug}/${content.slug}`;
    return (
      <PreserveSearchRedirect
        href={`/${creator.usernameNormalized}/${landingSlug}`}
      />
    );
  }

  // Build provider data for the landing page
  const listenPlaylistContext = getListenPlaylistContext(creator.settings);
  const providers = PRIMARY_PROVIDER_KEYS.map(key => {
    const link = content.providerLinks.find(l => l.providerId === key);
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
      const link = content.providerLinks.find(l => l.providerId === key);
      return {
        key,
        label: PROVIDER_CONFIG[key].label,
        accent: PROVIDER_CONFIG[key].accent,
        url: applyPlaylistContext(key, link?.url, listenPlaylistContext),
        confidence: link ? getProviderConfidence(link) : 'unknown',
      };
    })
    .filter(p => p.url);

  const allProviders = [...providers, ...secondaryProviders];
  // Check if any video provider links exist for "Use this sound"
  const hasVideoLinks = content.providerLinks.some(
    link => Boolean(link.url) && isVideoProviderKey(link.providerId)
  );
  const soundsUrl = hasVideoLinks
    ? `/${creator.usernameNormalized}/${content.slug}/sounds`
    : null;

  // Fetch track list + entity sameAs for structured data (errors silently ignored)
  const [trackList, artistSameAs] = await Promise.all([
    !isFixtureRequest &&
    content.type === 'release' &&
    content.totalTracks &&
    content.totalTracks > 0
      ? getReleaseTrackList(content.id).catch(() => null)
      : Promise.resolve(null),
    !isFixtureRequest
      ? getArtistEntitySameAs(creator.id, {
          musicbrainzId: creator.musicbrainzId,
          spotifyUrl: creator.spotifyUrl,
          appleMusicUrl: creator.appleMusicUrl,
          youtubeUrl: creator.youtubeUrl,
        }).catch(() => [] as string[])
      : Promise.resolve([] as string[]),
  ]);

  // Generate structured data for SEO
  const structuredData = generateMusicStructuredData(
    {
      type: content.type,
      title: content.title,
      slug: content.slug,
      artworkUrl: content.artworkUrl,
      releaseDate: content.releaseDate,
      providerLinks: content.providerLinks,
      artworkSizes: content.artworkSizes,
      releaseType: content.releaseType,
      totalTracks: content.totalTracks,
      credits: content.credits,
      primaryArtists: content.primaryArtists,
      durationMs: content.durationMs,
      isrc: content.isrc,
      trackNumber: content.trackNumber,
      inAlbum:
        content.type === 'track' &&
        content.releaseId &&
        content.releaseSlug &&
        content.releaseTitle
          ? {
              id: `${BASE_URL}/${creator.usernameNormalized}/${content.releaseSlug}#release`,
              title: content.releaseTitle,
              url: `${BASE_URL}/${creator.usernameNormalized}/${content.releaseSlug}`,
            }
          : null,
    },
    { ...creator, artistSameAs },
    trackList
  );

  const releasePhase = determineReleasePhase(
    content.releaseDate,
    content.revealDate,
    undefined,
    content.releaseTimeZone
  );
  const isUnreleased = releasePhase !== 'released';

  // Check if the creator's plan allows unreleased content features
  let showUnreleasedHero = false;
  let creatorEntitlements: Awaited<
    ReturnType<typeof getCreatorEntitlements>
  > | null = null;
  if (isUnreleased) {
    creatorEntitlements = await getCreatorEntitlements(creator.id);
    showUnreleasedHero =
      creatorEntitlements.entitlements.booleans.canAccessFutureReleases;
  }

  // Whether a returning fan sees Get Alerts once before skipping. Music videos
  // render a page without it.
  const returningFan =
    creator.isClaimed &&
    !isFixtureRequest &&
    !isUnreleased &&
    content.releaseType !== 'music_video'
      ? await getReturningFanState()
      : 'ended';

  // Check for promo downloads (released content only, not tracks or unreleased releases)
  const downloadUrl =
    !isFixtureRequest &&
    !isUnreleased &&
    content.type === 'release' &&
    content.id
      ? await checkPromoDownloads(
          content.id,
          creator.usernameNormalized,
          content.slug
        )
      : null;

  return (
    <>
      <script type='application/ld+json'>
        {safeJsonLdStringify(structuredData)}
      </script>

      {/* Client-side auto-redirect to preferred DSP (preserves ISR caching) */}
      {!isUnreleased && (
        <PreferredDspRedirect
          providerLinks={content.providerLinks.map(link => ({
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
            contentType: content.type,
            contentId: content.id,
            smartLinkSlug: content.slug,
          }}
          alertsArtistId={returningFan === 'ended' ? null : creator.id}
          countVisit={returningFan === 'counting'}
        />
      )}

      <ContentPageBody
        isUnreleased={!!isUnreleased}
        releasePhase={releasePhase}
        showUnreleasedHero={showUnreleasedHero}
        content={content}
        creator={creator}
        allProviders={allProviders}
        soundsUrl={soundsUrl}
        downloadUrl={downloadUrl}
      />
    </>
  );
}

type ArtistShape = {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
};

function makeArtistShape(creator: Creator, artistName: string): ArtistShape {
  return {
    id: creator.id,
    name: artistName,
    handle: creator.usernameNormalized,
    avatarUrl: creator.avatarUrl,
  };
}

function renderMysteryPhase(
  content: Content,
  artist: ArtistShape,
  showUnreleasedHero: boolean
): React.ReactNode {
  if (!content.revealDate) return null;
  return (
    <MysteryReleasePage
      revealDate={new Date(content.revealDate)}
      releaseTimeZone={releaseZone(content.releaseTimeZone)}
      artist={artist}
      minimal={!showUnreleasedHero}
    />
  );
}

function renderVideoRelease(
  content: Content,
  creator: Creator,
  artistName: string
): React.ReactNode | null {
  const videoMeta = (content.metadata ??
    {}) as unknown as Partial<MusicVideoMetadata>;
  const youtubeLink = content.providerLinks.find(
    l => l.providerId === 'youtube'
  );
  if (!videoMeta.youtubeVideoId) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        `[ContentPageBody] music_video release "${content.slug}" missing youtubeVideoId`
      );
    }
    return null;
  }
  return (
    <VideoReleasePage
      release={{
        title: content.title,
        slug: content.slug,
        artworkUrl: content.artworkUrl,
      }}
      artist={{
        id: creator.id,
        name: artistName,
        handle: creator.usernameNormalized,
        avatarUrl: creator.avatarUrl,
        ownerUserId: creator.userId ?? '',
      }}
      videoId={videoMeta.youtubeVideoId}
      youtubeUrl={
        youtubeLink?.url ??
        `https://www.youtube.com/watch?v=${videoMeta.youtubeVideoId}`
      }
    />
  );
}

function ContentPageBody({
  isUnreleased,
  releasePhase,
  showUnreleasedHero,
  content,
  creator,
  allProviders,
  soundsUrl,
  downloadUrl,
}: Readonly<{
  isUnreleased: boolean;
  releasePhase: 'mystery' | 'revealed' | 'released';
  showUnreleasedHero: boolean;
  content: Content;
  creator: Creator;
  allProviders: Array<{
    key: ProviderKey;
    label: string;
    accent: string;
    url: string | null;
    confidence?: import('@/lib/discography/types').ProviderConfidence;
  }>;
  soundsUrl: string | null;
  downloadUrl: string | null;
}>) {
  const ownerName = creator.displayName ?? creator.username;
  const artistByline = resolveSmartLinkArtistByline({
    primaryArtists: content.primaryArtists,
    ownerName,
    ownerHandle: creator.usernameNormalized,
  });
  const artistName = artistByline.text;
  const artist = makeArtistShape(creator, ownerName);
  const primaryArtistIds = new Set(
    (content.primaryArtists ?? []).map(entry => entry.artistId)
  );

  // Featured credits stay featured — they are never promoted into the byline.
  const owner = { name: ownerName, handle: creator.usernameNormalized };
  const featuredArtists: FeaturedArtist[] = canonicalizeReleaseArtistCredits(
    content.credits
      ?.find(g => g.role === 'featured_artist')
      ?.entries.filter(entry => !primaryArtistIds.has(entry.artistId))
      .map(e => ({ name: e.name, handle: e.handle })) ?? [],
    owner
  );

  // Mystery phase: revealDate is in the future, hide all details
  if (releasePhase === 'mystery' && content.revealDate) {
    return renderMysteryPhase(content, artist, showUnreleasedHero);
  }

  // Revealed phase: show full details with countdown to release
  if (isUnreleased && showUnreleasedHero) {
    return (
      <UnreleasedReleaseHero
        release={{
          slug: content.slug,
          title: content.title,
          artworkUrl: content.artworkUrl,
          releaseTimeZone: releaseZone(content.releaseTimeZone),
          releaseDate: content.releaseDate!,
        }}
        artist={artist}
      />
    );
  }

  if (isUnreleased) {
    return (
      <ScheduledReleasePage
        release={{
          slug: content.slug,
          title: content.title,
          artworkUrl: content.artworkUrl,
          releaseTimeZone: releaseZone(content.releaseTimeZone),
          releaseDate: toISOStringOrNull(content.releaseDate)!,
        }}
        artist={artist}
      />
    );
  }

  // Music video releases render an embedded YouTube player + email CTA
  if (content.releaseType === 'music_video') {
    const videoNode = renderVideoRelease(content, creator, artistName);
    if (videoNode) return videoNode;
  }

  return (
    <ReleaseLandingPage
      alertsArtist={creator.isClaimed ? creatorToArtist(creator) : null}
      release={{
        title: content.title,
        artworkUrl: content.artworkUrl,
        releaseDate: toISOStringOrNull(content.releaseDate),
      }}
      artist={{
        name: ownerName,
        handle: creator.usernameNormalized,
        avatarUrl: creator.avatarUrl,
      }}
      primaryArtists={artistByline.entries}
      featuredArtists={featuredArtists}
      providers={allProviders}
      credits={canonicalizeReleaseCreditGroups(content.credits, {
        name: ownerName,
        handle: creator.usernameNormalized,
      })}
      artworkSizes={content.artworkSizes}
      allowDownloads={
        (creator.settings as Record<string, unknown> | null)
          ?.allowArtworkDownloads === true
      }
      soundsUrl={soundsUrl}
      tracking={{
        contentType: content.type,
        contentId: content.id,
        smartLinkSlug: content.slug,
      }}
      claimBanner={
        creator.isClaimed
          ? null
          : {
              profileId: creator.id,
              username: creator.usernameNormalized,
            }
      }
      downloadUrl={downloadUrl}
    />
  );
}

/** Build the SEO description for a content page. */
function buildContentDescription(
  content: {
    title: string;
    releaseDate: Date | null;
    providerLinks: Array<{ providerId: string }>;
  },
  artistName: string,
  isUnreleased: boolean
): string {
  const releaseYear = content.releaseDate
    ? ` (${content.releaseDate.getUTCFullYear()})`
    : '';

  if (isUnreleased) {
    return `"${content.title}"${releaseYear} by ${artistName} isn't out yet. Get notified on Jovie when it launches.`;
  }

  const streamingPlatforms =
    content.providerLinks.length > 0
      ? content.providerLinks
          .slice(0, 3)
          .map(
            l =>
              PROVIDER_CONFIG[l.providerId as ProviderKey]?.label ||
              l.providerId
          )
          .join(', ')
      : 'Spotify, Apple Music';

  return `Listen to "${content.title}"${releaseYear} by ${artistName} on Jovie. Available on ${streamingPlatforms} and more.`;
}

function buildMetadataTitle(
  artistName: string,
  contentTitle: string,
  isMystery: boolean,
  isUnreleased: boolean
): string {
  if (isMystery) return `New music from ${artistName} - Coming Soon`;
  if (isUnreleased) return `${contentTitle} by ${artistName} - Coming Soon`;
  return `${contentTitle} by ${artistName} - Stream Now`;
}

function buildMetadataKeywords(
  artistName: string,
  contentTitle: string,
  contentType: string,
  isMystery: boolean
): string[] {
  if (isMystery) {
    return [artistName, `${artistName} music`, 'new music', 'coming soon'];
  }
  return [
    contentTitle,
    artistName,
    `${artistName} ${contentTitle}`,
    `${contentTitle} lyrics`,
    `${contentTitle} stream`,
    `${artistName} music`,
    `${artistName} ${contentType}`,
    'stream music',
    'music links',
  ];
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { username, slug } = await params;

  if (!username || !slug) {
    return NOT_FOUND_METADATA;
  }

  const normalizedUsername = username.toLowerCase();
  const opaqueDecision =
    await resolveOpaqueInternalProfileUsername(normalizedUsername);
  if (opaqueDecision.action === 'not_found') {
    // The page returns a 404 for this state, and Next automatically
    // injects <meta name="robots" content="noindex"> into every status > 400
    // render; an explicit robots meta here emitted a SECOND robots tag (the
    // JOV-12153 duplicate-robots class). Title-only, like the other miss
    // branches in this file.
    return NOT_FOUND_METADATA;
  }
  if (opaqueDecision.action === 'redirect') {
    permanentRedirect(opaqueInternalProfileRedirectPath(opaqueDecision, slug));
  }

  const isFixtureRequest =
    isScreenCertSmartLinkFixtureRequest(normalizedUsername);
  if (isFixtureRequest && slug !== SCREEN_CERT_SMARTLINK_RELEASE_SLUG) {
    return NOT_FOUND_METADATA;
  }

  const creator = isFixtureRequest
    ? SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR
    : await getCreatorByUsername(normalizedUsername);
  if (!creator) {
    const walk = await directCountdown(normalizedUsername, slug);
    if (walk)
      return {
        title: walk.content.title,
        robots: { index: false, follow: false },
      };
    return NOT_FOUND_METADATA;
  }

  const { content, releaseAliasSlug } = isFixtureRequest
    ? { content: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT, releaseAliasSlug: null }
    : await getSmartLinkContent(creator.id, slug);
  if (releaseAliasSlug) {
    return {
      alternates: {
        canonical: `${BASE_URL}/${creator.usernameNormalized}/${releaseAliasSlug}`,
      },
    };
  }
  if (!content) {
    const unpublished = await getUnpublishedReleasePresence(creator.id, slug);
    if (unpublished) {
      const artistName = creator.displayName ?? creator.username;
      return {
        title: `Coming soon · ${artistName}`,
        description: `Something new from ${artistName} is still in the works. Join the list.`,
        robots: { index: false, follow: false },
      };
    }
    return NOT_FOUND_METADATA;
  }

  const artistName = resolveSmartLinkArtistByline({
    primaryArtists: content.primaryArtists,
    ownerName: creator.displayName ?? creator.username,
    ownerHandle: creator.usernameNormalized,
  }).text;
  const contentType = content.type === 'release' ? 'album' : 'song';
  const canonicalUrl =
    content.type === 'track' && content.releaseSlug
      ? `${BASE_URL}/${creator.usernameNormalized}/${content.releaseSlug}/${content.slug}`
      : `${BASE_URL}/${creator.usernameNormalized}/${content.slug}`;

  const metadataPhase = determineReleasePhase(
    content.releaseDate,
    content.revealDate,
    undefined,
    content.releaseTimeZone
  );
  const isUnreleased = metadataPhase !== 'released';
  const isMystery = metadataPhase === 'mystery';

  const title = buildMetadataTitle(
    artistName,
    content.title,
    isMystery,
    isUnreleased
  );
  const description = isMystery
    ? `${artistName} has something new coming. Get notified when it launches.`
    : buildContentDescription(content, artistName, !!isUnreleased);
  const keywords = buildMetadataKeywords(
    artistName,
    content.title,
    contentType,
    isMystery
  );

  const ogType = content.type === 'release' ? 'music.album' : 'music.song';
  const ogTitle = isMystery
    ? `New music from ${artistName}`
    : `${content.title} by ${artistName}`;
  const image = buildOgImageMetadata(
    RELEASE_OG_ALT,
    creator.usernameNormalized,
    content.slug
  );

  return {
    title,
    description,
    keywords,
    authors: [{ name: artistName }],
    creator: artistName,
    metadataBase: new URL(BASE_URL),
    alternates: {
      canonical: canonicalUrl,
    },
    robots: getPublicProfileRobots(
      creator.usernameNormalized,
      creator.displayName
    ),
    openGraph: {
      type: ogType,
      title: ogTitle,
      description,
      url: canonicalUrl,
      siteName: 'Jovie',
      locale: 'en_US',
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      creator: COMPANY_IDENTITY.xHandle,
      site: COMPANY_IDENTITY.xHandle,
      images: [image],
    },
    other: {
      'music:musician': `${BASE_URL}/${creator.usernameNormalized}`,
      'music:release_type': content.releaseType ?? content.type,
      ...(content.releaseDate && {
        'music:release_date': toDateOnlySafe(content.releaseDate),
      }),
    },
  };
}
