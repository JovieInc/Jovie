import type { CanonicalArtistMetrics } from '@/lib/onboarding/canonical-metrics';
import {
  type OnboardingCatalogPreview,
  toPreviewPublicReleases,
} from '@/lib/onboarding/catalog-preview';
import type { OnboardingProfileDraft } from '@/lib/onboarding/profile-draft';
import type { OnboardingDspMatch } from './OnboardingToolArtifacts';

// What setup knows so far about the page being made.

export interface OnboardingProfileArtist {
  readonly tagline?: string | null;
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly imageUrl?: string | null;
  /**
   * Display follower count — always `metrics.spotifyFollowers` when metrics
   * are present. Kept as a convenience mirror; never store monthly listeners here.
   */
  readonly followers?: number | null;
  readonly metrics?: CanonicalArtistMetrics | null;
  readonly popularity?: number | null;
  readonly genres?: readonly string[];
  readonly dspMatches?: readonly OnboardingDspMatch[];
  /** JOV-9758: the artist's real catalog, rendered before any pricing step. */
  readonly catalog?: OnboardingCatalogPreview | null;
}

export interface OnboardingProfileBuilderState {
  readonly profileDraft?: OnboardingProfileDraft | null;
  readonly artist: OnboardingProfileArtist | null;
  readonly artistConfirmed: boolean;
  /** Server-confirmed handle (presentation for the /start step rail). */
  readonly handleConfirmed: boolean;
  readonly handle: string | null;
  readonly socialLinks: readonly string[];
}

export const EMPTY_ONBOARDING_PROFILE_BUILDER_STATE: OnboardingProfileBuilderState =
  {
    artist: null,
    artistConfirmed: false,
    handleConfirmed: false,
    handle: null,
    socialLinks: [],
  };

export function savePreview(
  username: string,
  artist: OnboardingProfileArtist | null,
  scratchName: string
) {
  return {
    artist: {
      id: artist?.id ?? username,
      username,
      displayName: artist?.name || scratchName || username,
      avatarUrl: artist?.imageUrl ?? null,
      bio: null,
      isVerified: false,
    },
    releases: artist
      ? toPreviewPublicReleases(artist.catalog, artist.name)
      : [],
  };
}
