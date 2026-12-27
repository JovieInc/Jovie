import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { loadPublicReleaseCredits } from '@/app/[username]/[slug]/_lib/data';
import {
  isScreenCertSmartLinkProfileRequest,
  SCREEN_CERT_SMARTLINK_ARTIST_NAME,
} from '@/app/[username]/[slug]/_lib/screen-cert-fixture';
import { routeDoor } from '@/lib/availability/doors';
import { getDoorAvailability } from '@/lib/availability/server';

// One-hour ISR. Publication is not decided by this cached render: the proxy
// asks /api/profile-publication on every request and refuses to serve this
// body when the handle is not published right now (JOV-8629 §6.2,
// lib/routing/profile-publication-edge.ts).
export const revalidate = 3600;

import type { ProfileMode } from '@/components/features/profile/contracts';
import type { PublicRelease } from '@/components/features/profile/releases/types';
import { UnfazedProfileClient } from '@/components/features/profile/UnfazedProfileClient';
import { BASE_URL } from '@/constants/app';
import { assertLiveProfileRoute } from '@/features/profile/live-profile-lock';
// Artist-paid audience data (view, pixels, funnel) must fire right after
// hydration with no idle or interaction gate, so these stay in the entry
// bundle; only heavy, non-revenue islands are lazy (JOV-10246).
import { ProfileViewTracker } from '@/features/profile/ProfileViewTracker';
import { getProfileModeDefinition } from '@/features/profile/registry';
import { StaticArtistPage } from '@/features/profile/StaticArtistPage';
import { JoviePixel } from '@/features/tracking/JoviePixel';
import { MetaPixel } from '@/features/tracking/MetaPixel';
import { SignupFunnelBeacon } from '@/features/tracking/SignupFunnelBeacon';
import {
  isProofProfileHandle,
  resolveProofClaimCta,
} from '@/lib/acquisition/proof-claim-funnel';
import { getClientTrackingToken } from '@/lib/analytics/tracking-token';
import {
  getProfileVisitorState,
  supportsDirectProfileClaim,
} from '@/lib/claim/visitor-state';
import { toPublicContacts } from '@/lib/contacts/mapper';
import {
  getCreditedArtistsWithProfiles,
  getStructuredReleaseCollaborators,
} from '@/lib/discography/artist-queries';
import { getEntityIdentityLinks } from '@/lib/entity/queries';
import { env } from '@/lib/env-server';
import { DEFAULT_PROFILE_PAC_ASSIGNMENT } from '@/lib/flags/profile-pac';
// profile-variant.ts does not read cookies; anonymous rendering avoids a viewer session lookup.
import {
  getMerchMvpEnabled,
  getProfileAlertOptInVariant,
  getProfilePacAssignment,
} from '@/lib/flags/profile-variant';
import { getLiveMerchCardsForProfile } from '@/lib/merch/service';
import { isFanSmsAvailable } from '@/lib/notifications/fan-sms.server';
import {
  buildProfileAeoContent,
  buildProfileAeoFaqStructuredData,
  buildStructuredCollaboratorParagraph,
} from '@/lib/profile/aeo-content';
import {
  collectEntityMentions,
  type EntityMentionContext,
} from '@/lib/profile/entity-mentions';
import { getConfirmedFeaturedPlaylistFallback } from '@/lib/profile/featured-playlist-fallback-data';
import {
  buildPublicProfileMetadata,
  PROFILE_ERROR_METADATA,
} from '@/lib/profile/metadata';
import { opaqueInternalProfileRedirectPath } from '@/lib/profile/opaque-internal-profile-handle';
import { resolveOpaqueInternalProfileUsername } from '@/lib/profile/opaque-internal-profile-handle.server';
import { schedulePublicCollaboratorProfileReconciliation } from '@/lib/profile/public-collaborator-reconciliation';
import { isYoungAudienceProfile } from '@/lib/profile/public-profile-access';
import { toPublicArtist } from '@/lib/profile/public-profile-settings';
import { isShopEnabled } from '@/lib/profile/shop-settings';
import { isUnclaimedStructuredCreditProfile } from '@/lib/profile/unclaimed-artist-profile';
import { resolveProfileMetaPixelIds } from '@/lib/profile-meta-pixel';
import { getCachedPublicReleasesForProfile } from '@/lib/releases/public-release-loader';
import { generateProfileStructuredData } from '@/lib/seo/structured-data';
import { resolveSpotifyArtistIdentity } from '@/lib/spotify/artist-id';
import { getUpcomingTourDatesForProfile } from '@/lib/tour-dates/queries';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { buildAvatarSizes } from '@/lib/utils/avatar-sizes';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';
import { logger } from '@/lib/utils/logger';
import {
  isReservedUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from '@/lib/validation/username-core';
import type { PublicContact } from '@/types/contacts';
import { DeferredAliasCollisionRecovery } from './_components/ProfileDeferredIslands';
import { PublicClaimBanner } from './_components/PublicClaimBanner';
import { PublicProfileErrorState } from './_components/PublicProfileErrorState';
import { getProfileStaticParams } from './_lib/profile-static-params';
import {
  getProfileAndLinks,
  type PublicProfileLoaderResult,
} from './_lib/public-profile-loader';

// Per-mode routes share a fresh profile loader with per-request deduplication.

/**
 * Pre-render featured artist profiles at build time to eliminate cold-start latency.
 * Limited to 100 profiles to keep build times reasonable.
 */
export async function generateStaticParams() {
  return getProfileStaticParams(100);
}

interface Props {
  readonly params: Promise<{
    readonly username: string;
    /** Private rewrite-only input; public requests never populate this. */
    readonly __profileMode?: ProfileMode;
  }>;
}
interface ArtistPageContentProps {
  readonly initialMode: ProfileMode;
  readonly username: string;
  readonly profileResult: PublicProfileLoaderResult;
}

function ScreenCertFixtureProfilePage() {
  return (
    <main>
      <h1 className='text-balance'>{SCREEN_CERT_SMARTLINK_ARTIST_NAME}</h1>
    </main>
  );
}

function assertValidProfileUsername(username: string) {
  if (
    username.length < USERNAME_MIN_LENGTH ||
    username.length > USERNAME_MAX_LENGTH ||
    !USERNAME_PATTERN.test(username) ||
    isReservedUsername(username)
  ) {
    notFound();
  }
}

async function enforceCanonicalPublicProfileUsername(username: string) {
  const decision = await resolveOpaqueInternalProfileUsername(username);
  if (decision.action === 'not_found') {
    notFound();
  }
  if (decision.action === 'redirect') {
    permanentRedirect(opaqueInternalProfileRedirectPath(decision));
  }
}

async function getPublicTourDates(
  profileId: string
): Promise<TourDateViewModel[]> {
  try {
    return await getUpcomingTourDatesForProfile(profileId);
  } catch (error) {
    logger.error(
      'Error fetching public profile tour dates',
      {
        error,
        profileId,
        route: '/[username]',
      },
      'public-profile'
    );
    return [];
  }
}

async function getPublicReleases(profileId: string): Promise<{
  readonly releases: Awaited<
    ReturnType<typeof getCachedPublicReleasesForProfile>
  >;
  readonly failed: boolean;
}> {
  try {
    return {
      releases: await getCachedPublicReleasesForProfile(profileId),
      failed: false,
    };
  } catch (error) {
    logger.error(
      'Error fetching public profile releases',
      {
        error,
        profileId,
        route: '/[username]',
      },
      'public-profile'
    );
    return { releases: [], failed: true };
  }
}

async function getPublicMerchCards(profileId: string) {
  try {
    const merchEnabled = await getMerchMvpEnabled(null);
    if (!merchEnabled) {
      return [];
    }

    return await getLiveMerchCardsForProfile(profileId);
  } catch (error) {
    logger.error(
      'Error fetching public profile merch cards',
      {
        error,
        profileId,
        route: '/[username]',
      },
      'public-profile'
    );
    return [];
  }
}

/**
 * Credited artists on this profile's catalog that have public Jovie profiles.
 * Used to link bio/AEO mentions to their pages; failures degrade to no links.
 */
async function getCreditedArtistsForMentions(profileId: string) {
  try {
    return await getCreditedArtistsWithProfiles(profileId);
  } catch (error) {
    logger.error(
      'Error fetching credited artists for entity mentions',
      {
        error,
        profileId,
        route: '/[username]',
      },
      'public-profile'
    );
    return [];
  }
}

async function getPublicReleaseCollaborators(
  profileId: string,
  ownerSpotifyId: string | null
) {
  if (!ownerSpotifyId) return [];

  try {
    return await getStructuredReleaseCollaborators(profileId, {
      ownerSpotifyId,
    });
  } catch (error) {
    logger.error(
      'Error fetching structured public release collaborators',
      {
        error,
        profileId,
        route: '/[username]',
      },
      'public-profile'
    );
    return [];
  }
}

async function ArtistPageContent({
  initialMode,
  username,
  profileResult,
}: Readonly<ArtistPageContentProps>) {
  const isPublicNoAuthSmoke = process.env.PUBLIC_NOAUTH_SMOKE === '1';

  // Keep viewer-cookie reads out of this anonymous render. The fresh loader
  // enforces current publication independently of the visitor session.
  // The jv_aid cookie is set by middleware on every request (analytics still
  // work). The alertOptInVariant defaults to 'button'; ProfileCompactTemplate
  // renders AnonCookieBootstrap which resolves the per-user variant client-side
  // via /api/profile/audience-anon-cookie and updates its own state.
  // Viewer geo reaches the client through the readable jv_country cookie the
  // proxy stamps on the response; ProfileCompactTemplate reads it post-mount
  // for DSP geo-sorting, so no server-side country input is passed here.

  const {
    profile,
    links,
    contacts,
    genres,
    status,
    creatorIsPro,
    creatorClerkId,
    creatorMetaPixelId,
    latestRelease,
    pressPhotos,
  } = profileResult;
  const pixelsAllowed = !isYoungAudienceProfile(profile?.settings);

  if (status === 'error') {
    return <PublicProfileErrorState retryHref={`/${username.toLowerCase()}`} />;
  }

  if (!profile) {
    notFound();
  }

  // Kick off independent DB queries immediately so they overlap with the
  // synchronous artist conversion, visitor-state, and tracking-token work below.
  const tourDatesPromise = getPublicTourDates(profile.id);
  const releasesPromise = getPublicReleases(profile.id);
  const merchCardsPromise = getPublicMerchCards(profile.id);
  const entityLinksPromise = getEntityIdentityLinks(profile.id);
  const creditedArtistsPromise = getCreditedArtistsForMentions(profile.id);
  const ownerSpotifyIdentity = resolveSpotifyArtistIdentity([
    profile.spotify_id,
    profile.spotify_url,
    ...links.filter(link => link.platform === 'spotify').map(link => link.url),
  ]);
  const releaseCollaboratorsPromise = getPublicReleaseCollaborators(
    profile.id,
    ownerSpotifyIdentity.spotifyArtistId
  );

  if (ownerSpotifyIdentity.status !== 'resolved') {
    logger.warn(
      'Structured collaborator prose omitted without one exact owner identity',
      {
        creatorProfileId: profile.id,
        identityStatus: ownerSpotifyIdentity.status,
        route: '/[username]',
      },
      'public-profile'
    );
  }

  const artist = toPublicArtist(profile);
  const isClaimed = Boolean(profile.is_claimed);
  const whyHref =
    !isClaimed &&
    (await getDoorAvailability(routeDoor('/claim/why'))).state === 'available'
      ? `/claim/why?profile=${encodeURIComponent(artist.handle)}`
      : null;
  const isProofProfile = isProofProfileHandle(artist.handle);
  const proofClaim = resolveProofClaimCta();
  const requiresVerifiedOwnership =
    !isClaimed && isUnclaimedStructuredCreditProfile(profile.settings);
  // Exact Spotify identity seeds a pending flow; onboarding action verifies match.
  const directClaimSupported = supportsDirectProfileClaim({
    spotifyId: profile.spotify_id,
  });
  const visitorState = getProfileVisitorState({
    profile: {
      id: profile.id,
      username: artist.handle,
      isClaimed,
      userId: profile.user_id,
      userClerkId: creatorClerkId,
      spotifyId: profile.spotify_id,
    },
    authUserId: null,
    pendingClaimContext: null,
  });

  // Generate a short-lived HMAC token so the client can authenticate its visit
  // tracking request to /api/audience/visit (requires TRACKING_TOKEN_SECRET).
  // Falls back to undefined gracefully if the secret is not configured.
  const visitTrackingToken =
    getClientTrackingToken(profile.id).token ?? undefined;

  const publicContacts: PublicContact[] = toPublicContacts(
    contacts,
    artist.name
  );
  const showPayButton = links.some(link => link.platform === 'venmo');
  const showBackButton =
    getProfileModeDefinition(initialMode).shell.showBackButton;
  const subtitle = getProfileModeDefinition(initialMode).subtitle;

  // Read profile photo download settings
  const profileSettings =
    (profile.settings as Record<string, unknown> | null) ?? {};
  const featuredPlaylistFallback =
    getConfirmedFeaturedPlaylistFallback(profileSettings);
  const allowPhotoDownloads =
    profileSettings.allowProfilePhotoDownloads === true;
  const photoDownloadSizes = buildAvatarSizes(
    profileSettings.avatarSizes as Record<string, string> | null | undefined,
    profile.avatar_url
  );

  // Await tour dates + releases (started above, non-blocking). Tour failures
  // still degrade to an empty list; catalog failures stay marked so Music
  // can show a recoverable error instead of a false empty catalog.
  // Sort server-side so the client doesn't need a useMemo sort
  const [
    tourDatesRaw,
    catalogResult,
    merchCards,
    alertOptInVariant,
    profilePacAssignment,
    entityLinks,
    creditedArtists,
    releaseCollaborators,
    releaseCredits,
  ] = await Promise.all([
    tourDatesPromise.catch(() => [] as TourDateViewModel[]),
    releasesPromise,
    merchCardsPromise,
    // Anonymous server renders use the default 'button' variant without a stableId.
    // AnonCookieBootstrap resolves the per-user variant on the client side.
    // .catch keeps a Statsig outage from failing the anonymous page render.
    getProfileAlertOptInVariant(null).catch(() => 'button' as const),
    getProfilePacAssignment(null).catch(() => DEFAULT_PROFILE_PAC_ASSIGNMENT),
    entityLinksPromise.catch(() => []),
    creditedArtistsPromise,
    releaseCollaboratorsPromise,
    // Latest-release credits ride this batch instead of a serial await.
    latestRelease?.id
      ? loadPublicReleaseCredits(latestRelease.id).catch(() => [])
      : [],
  ]);
  const tourDates = [...tourDatesRaw].sort(
    (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
  );
  const allReleases = catalogResult.releases;
  const catalogLoadFailed = catalogResult.failed;

  schedulePublicCollaboratorProfileReconciliation({
    creatorProfileId: profile.id,
    ownerSpotifyId: ownerSpotifyIdentity.spotifyArtistId,
    collaborators: releaseCollaborators,
  });

  // Serialize releases for client (query returns newest-first via DESC NULLS LAST)
  const releases: PublicRelease[] = allReleases.map(r => ({
    id: r.id,
    title: r.title,
    slug: r.slug ?? '',
    releaseType: r.releaseType,
    releaseDate: r.releaseDate,
    artworkUrl: r.artworkUrl,
    artistNames: r.artistNames,
    previewUrl: r.primaryPreviewUrl ?? null,
  }));

  // Entity-linked bio/AEO context: own releases (→ /{handle}/{slug}) and
  // credited artists with public Jovie profiles (→ /{handle}).
  const entityMentionContext: EntityMentionContext = {
    ownHandle: artist.handle,
    ownName: artist.name,
    releases: releases.map(release => ({
      title: release.title,
      slug: release.slug,
    })),
    artists: creditedArtists,
  };

  const aeoContent = buildProfileAeoContent({
    artist,
    genres,
    latestRelease,
    releases,
    tourDates,
    merchCards,
    socialLinks: links,
    releaseCollaborators,
    entityMentions: entityMentionContext,
  });

  // Generate structured data for SEO (after tour dates resolve)
  const structuredData = generateProfileStructuredData(
    profile,
    genres,
    links,
    tourDates,
    entityLinks,
    collectEntityMentions(entityMentionContext).map(mention => ({
      kind: mention.kind,
      name: mention.name,
      url: new URL(mention.href, BASE_URL).toString(),
    })),
    aeoContent.description.join(' ')
  );

  return (
    <>
      <DeferredAliasCollisionRecovery username={username} />
      {/* JSON-LD Structured Data for SEO — single @graph for all schemas */}
      <script type='application/ld+json'>
        {safeJsonLdStringify(structuredData)}
      </script>
      {/* FAQPage JSON-LD — feeds AI citation engines and Google FAQ rich results */}
      {aeoContent.faqs.length > 0 && (
        <script type='application/ld+json'>
          {safeJsonLdStringify(buildProfileAeoFaqStructuredData(aeoContent))}
        </script>
      )}

      {isPublicNoAuthSmoke ? null : (
        <ProfileViewTracker handle={artist.handle} artistId={artist.id} />
      )}
      {isPublicNoAuthSmoke || isClaimed ? null : (
        <SignupFunnelBeacon surface='profile_claim' trackLanding={false} />
      )}
      {isPublicNoAuthSmoke || !pixelsAllowed ? null : (
        <JoviePixel profileId={profile.id} />
      )}
      {isPublicNoAuthSmoke || !pixelsAllowed ? null : (
        <MetaPixel
          pixelIds={resolveProfileMetaPixelIds({
            handle: artist.handle,
            creatorMetaPixelId,
            joviePixelId: env.JOVIE_FACEBOOK_PIXEL_ID,
          })}
        />
      )}
      <StaticArtistPage
        mode={initialMode}
        artist={artist}
        socialLinks={links}
        contacts={publicContacts}
        subtitle={subtitle}
        showBackButton={showBackButton}
        showPayButton={showPayButton}
        showTourButton={true}
        profileBanner={
          <>
            <PublicClaimBanner
              profileHandle={artist.handle}
              displayName={artist.name}
              directClaimSupported={directClaimSupported}
              claimRequiresVerification={requiresVerifiedOwnership}
              isClaimed={isClaimed}
              visitorState={visitorState}
            />
            {whyHref && visitorState !== 'owner' && (
              <Link
                href={whyHref}
                prefetch={false}
                className='block bg-base py-2 text-center text-xs text-secondary-token underline underline-offset-4 focus-ring-themed'
              >
                Why does this page exist?
              </Link>
            )}
          </>
        }
        allowFanCapture={isClaimed}
        enableDynamicEngagement={creatorIsPro}
        smsEnabled={isFanSmsAvailable(creatorIsPro, 'US')}
        latestRelease={latestRelease}
        releaseCredits={releaseCredits}
        photoDownloadSizes={photoDownloadSizes}
        allowPhotoDownloads={allowPhotoDownloads}
        pressPhotos={pressPhotos}
        subscribeTwoStep
        alertOptInVariant={alertOptInVariant}
        profilePacAssignment={profilePacAssignment}
        genres={genres}
        tourDates={tourDates}
        visitTrackingToken={visitTrackingToken}
        showSubscriptionConfirmedBanner={!isPublicNoAuthSmoke}
        showShopButton={isShopEnabled(profileSettings)}
        showClaimFooter={
          (!isClaimed && (directClaimSupported || Boolean(whyHref))) ||
          isProofProfile
        }
        claimFooterHref={
          isProofProfile
            ? proofClaim.href
            : (whyHref ??
              `/${encodeURIComponent(artist.handle)}/claim?next=auth`)
        }
        claimFooterLabel={isProofProfile ? proofClaim.label : undefined}
        proofClaim={isProofProfile}
        profileSettings={{
          showOldReleases: profileSettings.showOldReleases === true,
        }}
        featuredPlaylistFallback={featuredPlaylistFallback}
        creditSegments={
          buildStructuredCollaboratorParagraph(
            artist.name,
            artist.handle,
            releaseCollaborators
          )?.segments
        }
        releases={releases}
        catalogLoadFailed={catalogLoadFailed}
        merchCards={merchCards}
        utilities={
          // JOV-6571 keeps broad AI off the canonical artist-site journey.
          isPublicNoAuthSmoke
            ? undefined
            : isProofProfile
              ? 'phone'
              : 'phone-and-ask'
        }
      />
    </>
  );
}

export default async function ArtistPage({ params }: Readonly<Props>) {
  assertLiveProfileRoute();
  const { username, __profileMode: initialMode = 'profile' } = await params;
  assertValidProfileUsername(username);

  if (username.toLowerCase() === 'unfazed') {
    return <UnfazedProfileClient />;
  }

  if (isScreenCertSmartLinkProfileRequest(username)) {
    return <ScreenCertFixtureProfilePage />;
  }

  await enforceCanonicalPublicProfileUsername(username);

  // Resolve a missing/private profile before rendering so the segment keeps its
  // profile-specific not-found UI and a real HTTP 404.
  //
  // There is deliberately no Suspense boundary and no loading fallback here.
  // The page is ISR, so the cached HTML is complete either way; a boundary only
  // buried the real content (artwork, name) in a hidden segment that React
  // reveals from a throttled inline script, which made the claim-link LCP swing
  // between 1.7s and 6.0s on the throttled-mobile entry gate (budget 4000ms).
  const profileResult = await getProfileAndLinks(username, 'direct');
  if (profileResult.status === 'not_found') {
    notFound();
  }

  return (
    <ArtistPageContent
      initialMode={initialMode}
      username={username}
      profileResult={profileResult}
    />
  );
}

// Generate metadata for the page with comprehensive SEO.
// Delegates to the shared builder in lib/profile/metadata.ts so that the
// canonical profile metadata shape is defined in one place and consumed by
// every public-profile route.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  assertValidProfileUsername(username);

  if (username.toLowerCase() === 'unfazed') {
    return {
      title: 'Unfazed | Jovie',
      robots: { index: false, follow: false },
    };
  }

  if (isScreenCertSmartLinkProfileRequest(username)) {
    return {
      title: `${SCREEN_CERT_SMARTLINK_ARTIST_NAME} | Jovie`,
      robots: { index: false, follow: false },
    };
  }

  await enforceCanonicalPublicProfileUsername(username);

  const profileResult = await getProfileAndLinks(username, 'direct');
  const { profile, genres, status, latestRelease } = profileResult;

  if (status === 'error') {
    return PROFILE_ERROR_METADATA;
  }

  if (!profile) {
    notFound();
  }

  const metadata = buildPublicProfileMetadata({
    profile,
    genres,
    isClaimed: Boolean(profile.is_claimed),
    hasPublicRelease: latestRelease !== null,
  });
  return profileResult.signupWalk
    ? { ...metadata, robots: { index: false, follow: false } }
    : metadata;
}
