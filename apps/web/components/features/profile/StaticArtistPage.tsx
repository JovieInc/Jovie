import type { ReactNode } from 'react';
import type { SmartLinkCreditGroup } from '@/app/[username]/[slug]/_lib/data';
import type {
  ProfileMode,
  ProfileUtilities,
} from '@/features/profile/contracts';
import { assertLiveProfileRoute } from '@/features/profile/live-profile-lock';
import type { PublicRelease } from '@/features/profile/releases/types';
import { ProfileCompactTemplate } from '@/features/profile/templates/ProfileCompactTemplate';
import { buildProfilePublicViewModel } from '@/features/profile/view-models';
import type { DiscogRelease } from '@/lib/db/schema/content';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import type { ProfilePacAssignment } from '@/lib/flags/profile-pac';
import type { PublicMerchCard } from '@/lib/merch/types';
import type { EntityMentionSegment } from '@/lib/profile/entity-mentions';
import type { ConfirmedFeaturedPlaylistFallback } from '@/lib/profile/featured-playlist-fallback';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { ProfileAnalyticsContext } from '@/lib/tracking/profile-analytics-context';
import type { AvatarSize } from '@/lib/utils/avatar-sizes';
import type { PublicContact } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { PressPhoto } from '@/types/press-photos';
import { PublicProfileUtilities } from './PublicProfileUtilities';

export type StaticArtistPagePresentation = 'full-public' | 'compact-preview';

export interface StaticArtistPageProps {
  readonly mode: ProfileMode;
  readonly artist: Artist;
  readonly socialLinks: LegacySocialLink[];
  readonly contacts: PublicContact[];
  readonly subtitle: string;
  readonly showPayButton?: boolean;
  readonly showBackButton: boolean;
  readonly showTourButton?: boolean;
  readonly showFooter?: boolean;
  readonly utilities?: ProfileUtilities;
  /** Optional claim-safe banner rendered by the compact shell layer. */
  readonly profileBanner?: ReactNode;
  /** Whether fan-capture actions are available for this profile. */
  readonly allowFanCapture?: boolean;
  readonly enableDynamicEngagement?: boolean;
  readonly latestRelease?: DiscogRelease | null;
  readonly photoDownloadSizes?: AvatarSize[];
  readonly allowPhotoDownloads?: boolean;
  readonly pressPhotos?: PressPhoto[];
  readonly subscribeTwoStep?: boolean;
  readonly alertOptInVariant?: ProfileAlertOptInVariant;
  readonly profilePacAssignment?: ProfilePacAssignment;
  readonly genres?: string[] | null;
  readonly tourDates?: TourDateViewModel[];
  readonly visitTrackingToken?: string;
  readonly showSubscriptionConfirmedBanner?: boolean;
  readonly showShopButton?: boolean;
  readonly profileSettings?: {
    readonly showOldReleases?: boolean;
  } | null;
  readonly featuredPlaylistFallback?: ConfirmedFeaturedPlaylistFallback | null;
  readonly viewerCountryCode?: string | null;
  readonly presentation?: StaticArtistPagePresentation;
  /** compact-preview only: false drops the preview label and exit link. */
  readonly showPreviewLabel?: boolean;
  readonly releases?: readonly PublicRelease[];
  readonly catalogLoadFailed?: boolean;
  readonly merchCards?: readonly PublicMerchCard[];
  readonly hideJovieBranding?: boolean;
  readonly hideMoreMenu?: boolean;
  readonly showClaimFooter?: boolean;
  readonly claimFooterHref?: string | null;
  readonly claimFooterLabel?: string;
  readonly proofClaim?: boolean;
  readonly releaseCredits?: readonly SmartLinkCreditGroup[];
  /** Selected-credits segments for the About destination (JOV-6199). */
  readonly creditSegments?: readonly EntityMentionSegment[];
}

export function StaticArtistPage({
  mode,
  artist,
  socialLinks,
  contacts,
  subtitle,
  showPayButton,
  showBackButton,
  showTourButton,
  showFooter,
  utilities,
  profileBanner,
  allowFanCapture = true,
  latestRelease,
  enableDynamicEngagement = false,
  subscribeTwoStep = false,
  alertOptInVariant = 'button',
  profilePacAssignment,
  genres,
  pressPhotos = [],
  allowPhotoDownloads = false,
  photoDownloadSizes = [],
  tourDates = [],
  visitTrackingToken,
  showSubscriptionConfirmedBanner = false,
  showShopButton = false,
  profileSettings,
  featuredPlaylistFallback,
  viewerCountryCode,
  presentation = 'full-public',
  showPreviewLabel = true,
  releases,
  catalogLoadFailed = false,
  merchCards,
  hideJovieBranding = false,
  hideMoreMenu = false,
  showClaimFooter = false,
  claimFooterHref = null,
  claimFooterLabel,
  proofClaim = false,
  releaseCredits,
  creditSegments,
}: StaticArtistPageProps) {
  assertLiveProfileRoute();
  const viewModel = buildProfilePublicViewModel({
    mode,
    artist,
    socialLinks,
    contacts,
    showPayButton,
    subtitle,
    showBackButton,
    showTourButton,
    showFooter,
    latestRelease,
    enableDynamicEngagement,
    subscribeTwoStep,
    alertOptInVariant,
    profilePacAssignment,
    genres,
    pressPhotos,
    allowPhotoDownloads,
    photoDownloadSizes,
    tourDates,
    visitTrackingToken,
    showSubscriptionConfirmedBanner,
    showShopButton,
    profileSettings,
    featuredPlaylistFallback,
    merchCards,
  });

  // Live public profiles and compact preview callers intentionally share the
  // same Apple-native compact shell. Homepage preview uses ProfileCompactSurface
  // directly, so StaticArtistPage should stay aligned to the current public UI.
  const profile = (
    <ProfileCompactTemplate
      key={`${presentation}-${viewModel.artist.id}`}
      mode={viewModel.mode}
      artist={viewModel.artist}
      socialLinks={viewModel.socialLinks}
      contacts={viewModel.contacts}
      showPayButton={viewModel.showPayButton}
      latestRelease={viewModel.latestRelease}
      profileBanner={profileBanner}
      allowFanCapture={allowFanCapture}
      enableDynamicEngagement={viewModel.enableDynamicEngagement}
      subscribeTwoStep={viewModel.subscribeTwoStep}
      alertOptInVariant={viewModel.alertOptInVariant}
      profilePacAssignment={viewModel.profilePacAssignment}
      genres={viewModel.genres}
      pressPhotos={viewModel.pressPhotos}
      allowPhotoDownloads={viewModel.allowPhotoDownloads}
      photoDownloadSizes={viewModel.photoDownloadSizes}
      tourDates={viewModel.tourDates}
      visitTrackingToken={viewModel.visitTrackingToken}
      showSubscriptionConfirmedBanner={
        viewModel.showSubscriptionConfirmedBanner
      }
      profileSettings={viewModel.profileSettings}
      featuredPlaylistFallback={viewModel.featuredPlaylistFallback}
      viewerCountryCode={viewerCountryCode}
      releases={releases}
      catalogLoadFailed={catalogLoadFailed}
      merchCards={viewModel.merchCards}
      hideJovieBranding={hideJovieBranding}
      hideMoreMenu={hideMoreMenu}
      showClaimFooter={showClaimFooter}
      claimFooterHref={claimFooterHref}
      claimFooterLabel={claimFooterLabel}
      proofClaim={proofClaim}
      releaseCredits={releaseCredits}
      creditSegments={creditSegments}
      embeddedPreview={presentation === 'compact-preview'}
      showPreviewLabel={showPreviewLabel}
    />
  );
  const surface =
    presentation === 'compact-preview' ? (
      <ProfileAnalyticsContext value={false}>{profile}</ProfileAnalyticsContext>
    ) : (
      profile
    );
  return (
    <PublicProfileUtilities
      handle={viewModel.artist.handle}
      artistName={viewModel.artist.name}
      utilities={presentation === 'full-public' ? utilities : undefined}
    >
      {surface}
    </PublicProfileUtilities>
  );
}
