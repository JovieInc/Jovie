import 'server-only';

import { artistProofStage } from '@/lib/claim/artist-proof';
import {
  isProofBlockingPublication,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import type { CreatorProfile } from '@/lib/db/schema/profiles';
import type {
  DashboardData,
  ServerDashboardData,
} from './actions/dashboard-data';

function projectProfile(profile: CreatorProfile) {
  return {
    id: profile.id,
    userId: profile.userId,
    username: profile.username,
    usernameNormalized: profile.usernameNormalized,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
    creatorType: profile.creatorType,
    spotifyId: profile.spotifyId,
    spotifyUrl: profile.spotifyUrl,
    appleMusicId: profile.appleMusicId,
    appleMusicUrl: profile.appleMusicUrl,
    youtubeMusicId: profile.youtubeMusicId,
    youtubeUrl: profile.youtubeUrl,
    deezerId: profile.deezerId,
    tidalId: profile.tidalId,
    soundcloudId: profile.soundcloudId,
    venmoHandle: profile.venmoHandle,
    location: profile.location,
    activeSinceYear: profile.activeSinceYear,
    genres: profile.genres,
    careerHighlights: profile.careerHighlights,
    targetPlaylists: profile.targetPlaylists,
    isPublic: profile.isPublic,
    ownerPublicationChoice: profile.ownerPublicationChoice,
    proofPending: isProofBlockingPublication(profile.settings),
    isVerified: profile.isVerified,
    isFeatured: profile.isFeatured,
    marketingOptOut: profile.marketingOptOut,
    theme: profile.theme,
    settings: profile.settings,
    createdAt: profile.createdAt,
    profileEditVersion: profile.profileEditVersion,
    onboardingCompletedAt: profile.onboardingCompletedAt,
  };
}

export type DashboardProfile = ReturnType<typeof projectProfile>;

/** Project dashboard data before it crosses the shell's client boundary. */
export function projectDashboardShellData(
  data: ServerDashboardData
): DashboardData {
  return {
    ...data,
    claimStage: artistProofStage(
      readClaimVerification(data.selectedProfile?.settings)
    ),
    user: data.user ? { id: data.user.id } : null,
    creatorProfiles: data.creatorProfiles.map(projectProfile),
    selectedProfile: data.selectedProfile
      ? projectProfile(data.selectedProfile)
      : null,
  };
}
