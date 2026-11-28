'use server';

import { and, eq, ne } from 'drizzle-orm';
import { unstable_noStore as noStore, revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { APP_ROUTES } from '@/constants/routes';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { getCachedAuth } from '@/lib/auth/cached';
import { invalidateProxyUserStateCache } from '@/lib/auth/proxy-state';
import { withDbSessionTx } from '@/lib/auth/session';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import { claimVerificationPendingMessage } from '@/lib/claim/claim-verification';
import {
  getClaimVerificationReach,
  requestClaimVerification,
} from '@/lib/claim/claim-verification.server';
import {
  clearPendingClaimContext,
  readPendingClaimContext,
} from '@/lib/claim/context';
import { claimPrebuiltProfileForUser } from '@/lib/claim/finalize';
import {
  prepareSelfServeClaimProof,
  requireFunnelDelivery,
} from '@/lib/claim/self-serve-claim-proof.server';
import { type DbOrTransaction, db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db/errors';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type SpotifyImportResult,
  syncReleasesFromSpotify,
} from '@/lib/discography/spotify-import';
import {
  processDspArtistDiscoveryJobStandalone,
  processMusicFetchEnrichmentJob,
} from '@/lib/dsp-enrichment/jobs';
import { isE2EFastOnboardingEnabled } from '@/lib/e2e/runtime';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { isSecureEnv } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { createOnboardingReceiptPendingError } from '@/lib/errors/onboarding';
import { attributeLeadSignupFromAppUserId } from '@/lib/leads/funnel-events';
import {
  getArtistIdentityConfidence,
  requestArtistIdentityConfirmation,
} from '@/lib/music-resolver/artist-identity-confidence.server';
import { musicfetchNetworkAllowed } from '@/lib/music-resolver/musicfetch-gate';
import { refreshFeaturedPlaylistFallbackCandidate } from '@/lib/profile/featured-playlist-fallback';
import {
  assertSpotifyProfileIdentityAvailable,
  SpotifyProfileIdentityConflictError,
} from '@/lib/profile/spotify-profile-identity';
import {
  isUnclaimedStructuredCreditProfile,
  markStructuredCreditProfileClaimed,
} from '@/lib/profile/unclaimed-artist-profile';
import { trackServerEvent, trackServerEventTx } from '@/lib/server-analytics';
import { ACQUISITION_COOKIE_NAME } from '@/lib/tracking/consent';
import { finalizePostOnboarding } from './post-onboarding';

const SPOTIFY_ALREADY_CLAIMED_MESSAGE =
  'This Spotify artist is already linked to another Jovie account. Please sign in with the original account or choose a different artist.';
const SPOTIFY_UNCLAIMED_PROFILE_MESSAGE =
  'This artist already has an unclaimed Jovie profile and requires verified ownership before it can be claimed.';
const DSP_DISCOVERY_PROVIDERS = [
  'apple_music',
  'deezer',
  'musicbrainz',
] as const;

export interface ConnectOnboardingSpotifyArtistParams {
  artistName: string;
  includeTracks?: boolean;
  profileId: string;
  skipMusicFetchEnrichment?: boolean;
  spotifyArtistId: string;
  spotifyArtistUrl: string;
}

export interface ConnectOnboardingSpotifyArtistResult {
  artistName: string;
  imported: number;
  importing: boolean;
  message: string;
  success: boolean;
  /**
   * The artist is above the claim-verification reach threshold: the identity
   * was not linked and a verification request was stored instead.
   */
  verificationPending?: boolean;
  /** Identity linked and catalog imported; page private until proof. */
  proofPending?: boolean;
}

function isSpotifyIdUniqueViolation(error: unknown): boolean {
  return isUniqueViolation(error, 'creator_profiles_spotify_id_unique');
}

function normalizeSpotifyArtistUrl(rawUrl: string, spotifyArtistId: string) {
  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) {
    return `https://open.spotify.com/artist/${encodeURIComponent(spotifyArtistId)}`;
  }

  try {
    const parsed = new URL(trimmedUrl);
    const hostOk =
      parsed.hostname === 'open.spotify.com' ||
      parsed.hostname === 'spotify.com' ||
      parsed.hostname.endsWith('.spotify.com');
    const protocolOk = ['http:', 'https:'].includes(parsed.protocol);
    const pathOk = parsed.pathname.includes('/artist/');

    if (protocolOk && hostOk && pathOk) {
      return parsed.toString();
    }
  } catch {
    // Fall back to the canonical Spotify artist URL below.
  }

  return `https://open.spotify.com/artist/${encodeURIComponent(spotifyArtistId)}`;
}

async function getOtherExactSpotifyProfiles(
  database: DbOrTransaction,
  spotifyArtistId: string,
  currentProfileId: string
) {
  return database
    .select({
      id: creatorProfiles.id,
      isClaimed: creatorProfiles.isClaimed,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.spotifyId, spotifyArtistId),
        ne(creatorProfiles.id, currentProfileId)
      )
    )
    .limit(2);
}

function deriveSpotifyImportStatus(result: SpotifyImportResult) {
  if (result.success || result.releases.length > 0 || result.imported > 0) {
    return 'complete' as const;
  }

  return 'failed' as const;
}

function buildInlineDspDiscoveryDedupKey(
  creatorProfileId: string,
  spotifyArtistId: string
): string {
  return [
    'inline_dsp_discovery',
    creatorProfileId,
    spotifyArtistId,
    [...DSP_DISCOVERY_PROVIDERS].join('|'),
  ].join(':');
}

function buildInlineMusicFetchDedupKey(
  creatorProfileId: string,
  spotifyArtistId: string
): string {
  return [
    'inline_musicfetch_enrichment',
    creatorProfileId,
    spotifyArtistId,
  ].join(':');
}

async function markSpotifyImportFailed(profileId: string): Promise<void> {
  try {
    const [latest] = await db
      .select({ settings: creatorProfiles.settings })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);
    const latestSettings = (latest?.settings ?? {}) as Record<string, unknown>;

    await db
      .update(creatorProfiles)
      .set({
        settings: { ...latestSettings, spotifyImportStatus: 'failed' },
        updatedAt: new Date(),
      })
      .where(eq(creatorProfiles.id, profileId));
  } catch {
    // Best-effort update inside the error path.
  }
}

async function getOwnedProfile(profileId: string, appUserId: string) {
  const [profile] = await db
    .select({
      dbUserId: users.id,
      handle: creatorProfiles.usernameNormalized,
      id: creatorProfiles.id,
      isAdmin: effectiveIsAdmin,
      isClaimed: creatorProfiles.isClaimed,
      settings: creatorProfiles.settings,
      spotifyId: creatorProfiles.spotifyId,
    })
    .from(creatorProfiles)
    .innerJoin(users, eq(users.id, creatorProfiles.userId))
    .where(and(eq(creatorProfiles.id, profileId), eq(users.id, appUserId)))
    .limit(1);

  if (!profile) {
    throw new Error('Profile not found');
  }

  return profile;
}

function getDirectClaimValidationMessage(params: {
  readonly expectedSpotifyArtistId: string | null | undefined;
  readonly isAwaitingMatch: boolean;
  readonly selectedSpotifyArtistId: string;
}): string | null {
  if (!params.isAwaitingMatch) return null;
  if (!params.expectedSpotifyArtistId) {
    return 'This profile needs a claim link before it can be claimed.';
  }
  if (params.expectedSpotifyArtistId !== params.selectedSpotifyArtistId) {
    return 'Please choose the Spotify artist already attached to this profile.';
  }
  return null;
}

export async function connectOnboardingSpotifyArtist(
  params: ConnectOnboardingSpotifyArtistParams
): Promise<ConnectOnboardingSpotifyArtistResult> {
  noStore();

  const { isBlacklistedSpotifyId } = await import('@/lib/spotify/blacklist');
  if (isBlacklistedSpotifyId(params.spotifyArtistId)) {
    return {
      success: false,
      importing: false,
      message: 'This artist profile is not available for claiming.',
      imported: 0,
      artistName: params.artistName,
    };
  }

  const { userId } = await getCachedAuth();
  if (!userId) {
    throw new Error('Unauthorized');
  }

  const profile = await getOwnedProfile(params.profileId, userId);
  const pendingClaim = await readPendingClaimContext({
    username: profile.handle,
  });
  const isDirectClaim =
    pendingClaim?.mode === 'direct_profile' &&
    pendingClaim.creatorProfileId === profile.id;
  const isDirectClaimAwaitingMatch =
    isDirectClaim && profile.isClaimed !== true;
  const directClaimValidationMessage = getDirectClaimValidationMessage({
    expectedSpotifyArtistId: pendingClaim?.expectedSpotifyArtistId,
    isAwaitingMatch: isDirectClaimAwaitingMatch,
    selectedSpotifyArtistId: params.spotifyArtistId,
  });

  if (directClaimValidationMessage) {
    return {
      success: false,
      importing: false,
      message: directClaimValidationMessage,
      imported: 0,
      artistName: params.artistName,
    };
  }

  const currentSettings = (profile.settings ?? {}) as Record<string, unknown>;
  const existingClaims = await getOtherExactSpotifyProfiles(
    db,
    params.spotifyArtistId,
    profile.id
  );

  // Claim integrity: a high-reach artist is never attached self-serve, even with an
  // exact Spotify-ID match. A verification request goes on the requester's own profile
  // instead; payment still moves it to pending_verification (lib/claim/claim-verification.ts).
  const claimedElsewhere = existingClaims.some(
    existing => existing.isClaimed === true
  );
  if (!claimedElsewhere && profile.spotifyId !== params.spotifyArtistId) {
    const reach = await getClaimVerificationReach(params.spotifyArtistId);
    if (reach !== null) {
      const entitlements = await getCurrentUserEntitlements();
      await requestClaimVerification({
        profileId: profile.id,
        spotifyArtistId: params.spotifyArtistId,
        artistName: params.artistName || null,
        reach,
        paid: entitlements.isPro && !entitlements.isTrialing,
        acquisitionId: (await cookies()).get(ACQUISITION_COOKIE_NAME)?.value,
      });
      return {
        success: false,
        verificationPending: true,
        importing: false,
        message: claimVerificationPendingMessage(params.artistName),
        imported: 0,
        artistName: params.artistName,
      };
    }
  }

  if (existingClaims.length > 0) {
    const hasUnclaimedStructuredProfile = existingClaims.some(
      existing =>
        existing.isClaimed !== true &&
        isUnclaimedStructuredCreditProfile(existing.settings)
    );
    return {
      success: false,
      importing: false,
      message: hasUnclaimedStructuredProfile
        ? SPOTIFY_UNCLAIMED_PROFILE_MESSAGE
        : SPOTIFY_ALREADY_CLAIMED_MESSAGE,
      imported: 0,
      artistName: params.artistName,
    };
  }

  const claimProof = prepareSelfServeClaimProof({
    profile,
    settings: currentSettings,
    spotifyArtistId: params.spotifyArtistId,
    artistName: params.artistName || null,
    directClaim: isDirectClaimAwaitingMatch,
  });

  try {
    if (isDirectClaimAwaitingMatch) {
      const claimedSettings = markStructuredCreditProfileClaimed(
        {
          ...currentSettings,
          spotifyArtistName: params.artistName,
          spotifyImportStatus: 'importing',
          spotifyImportTotal: 0,
        },
        new Date()
      );

      await withDbSessionTx(
        async tx => {
          await assertSpotifyProfileIdentityAvailable(
            tx,
            params.spotifyArtistId,
            profile.id
          );
          await claimPrebuiltProfileForUser(tx, {
            userId: profile.dbUserId,
            creatorProfileId: profile.id,
            expectedUsername: profile.handle,
            displayName:
              params.artistName ||
              (currentSettings.spotifyArtistName as string) ||
              profile.handle,
            source: 'direct_profile_spotify_match',
            finalizeOnboarding: true,
            ...(claimProof.record ? { publish: false } : {}),
          });

          // Durable funnel events commit atomically with the claim inside
          // this transaction; stable identities deduplicate retries.
          await requireFunnelDelivery(
            'claim_completed',
            await trackServerEventTx(
              tx,
              'claim_completed',
              { profileId: profile.id, source: 'direct_profile_spotify_match' },
              { eventIdentity: `claim_completed:${profile.id}` }
            )
          );
          await requireFunnelDelivery(
            'activation_achieved',
            await trackServerEventTx(
              tx,
              'activation_achieved',
              { profileId: profile.id, source: 'onboarding_completed' },
              { eventIdentity: `activation_achieved:${profile.id}` }
            )
          );
          await claimProof.recordCreated(tx);

          await tx
            .update(creatorProfiles)
            .set({
              spotifyId: params.spotifyArtistId,
              spotifyUrl: params.spotifyArtistUrl,
              settings: claimProof.apply(claimedSettings),
              updatedAt: new Date(),
            })
            .where(eq(creatorProfiles.id, profile.id));
        },
        { clerkUserId: userId }
      );
    } else {
      await withDbSessionTx(
        async tx => {
          await assertSpotifyProfileIdentityAvailable(
            tx,
            params.spotifyArtistId,
            profile.id
          );
          await tx
            .update(creatorProfiles)
            .set({
              spotifyId: params.spotifyArtistId,
              spotifyUrl: params.spotifyArtistUrl,
              settings: claimProof.apply({
                ...currentSettings,
                spotifyArtistName: params.artistName,
                spotifyImportStatus: 'importing',
                spotifyImportTotal: 0,
              }),
              updatedAt: new Date(),
            })
            .where(eq(creatorProfiles.id, profile.id));
          await claimProof.recordCreated(tx);
        },
        { clerkUserId: userId }
      );
    }
  } catch (error) {
    if (
      error instanceof SpotifyProfileIdentityConflictError ||
      isSpotifyIdUniqueViolation(error)
    ) {
      return {
        success: false,
        importing: false,
        message: SPOTIFY_ALREADY_CLAIMED_MESSAGE,
        imported: 0,
        artistName: params.artistName,
      };
    }

    throw error;
  }

  claimProof.scheduleReview();

  // The direct claim is now persisted. Also reconcile on retry when the
  // profile is already claimed but the attribution cookie survived a failure.
  try {
    await attributeLeadSignupFromAppUserId(userId);
  } catch (error) {
    throw createOnboardingReceiptPendingError(error);
  }

  if (isDirectClaim) {
    const cookieStore = await cookies();
    cookieStore.set('jovie_onboarding_complete', '1', {
      httpOnly: true,
      secure: isSecureEnv(),
      sameSite: 'lax',
      maxAge: 120,
      path: '/',
    });

    await Promise.allSettled([
      clearPendingClaimContext(),
      invalidateProfileCache(profile.handle),
      invalidateProxyUserStateCache(userId),
    ]);
    await finalizePostOnboarding(userId, profile.handle);
  }

  const finalizeSpotifyImport = async (
    result: SpotifyImportResult
  ): Promise<void> => {
    const spotifyImportStatus = deriveSpotifyImportStatus(result);

    const [latest] = await db
      .select({ settings: creatorProfiles.settings })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profile.id))
      .limit(1);
    const latestSettings = (latest?.settings ?? {}) as Record<string, unknown>;

    await db
      .update(creatorProfiles)
      .set({
        spotifyId: params.spotifyArtistId,
        spotifyUrl: normalizeSpotifyArtistUrl(
          params.spotifyArtistUrl,
          params.spotifyArtistId
        ),
        settings: {
          ...latestSettings,
          spotifyArtistName:
            params.artistName || (latestSettings.spotifyArtistName as string),
          spotifyImportStatus,
          spotifyImportTotal: result.total,
        },
        updatedAt: new Date(),
      })
      .where(eq(creatorProfiles.id, profile.id));

    invalidateReleaseCaches(userId, profile.id);
    revalidatePath(APP_ROUTES.RELEASES);

    if (!result.success) {
      return;
    }

    await trackServerEvent('releases_synced', {
      profileId: profile.id,
      imported: result.imported,
      source: 'spotify',
      isInitialConnect: true,
    });

    const spotifyUrlForEnrichment = normalizeSpotifyArtistUrl(
      params.spotifyArtistUrl,
      params.spotifyArtistId
    );

    try {
      const discoveryResult = await processDspArtistDiscoveryJobStandalone({
        creatorProfileId: profile.id,
        spotifyArtistId: params.spotifyArtistId,
        targetProviders: DSP_DISCOVERY_PROVIDERS,
        dedupKey: buildInlineDspDiscoveryDedupKey(
          profile.id,
          params.spotifyArtistId
        ),
      });

      if (discoveryResult.errors.length > 0) {
        void captureError(
          'DSP artist discovery inline processing completed with errors on connect',
          new Error(discoveryResult.errors.join('; ')),
          {
            action: 'connectOnboardingSpotifyArtist',
            creatorProfileId: profile.id,
            spotifyArtistId: params.spotifyArtistId,
          }
        );
      }
    } catch (error) {
      void captureError(
        'DSP artist discovery inline processing failed on connect',
        error,
        {
          action: 'connectOnboardingSpotifyArtist',
          creatorProfileId: profile.id,
        }
      );
    }

    // Right-artist gate (JOV-7323): after discovery records ISRC evidence,
    // a profile below the confidence bar asks its owner to confirm the
    // artist in-product instead of being auto-approved.
    try {
      const identity = await getArtistIdentityConfidence(profile.id);
      if (identity) await requestArtistIdentityConfirmation(identity);
    } catch (error) {
      void captureError('Artist identity confidence check failed', error, {
        action: 'connectOnboardingSpotifyArtist',
        creatorProfileId: profile.id,
      });
    }

    if (!params.skipMusicFetchEnrichment && musicfetchNetworkAllowed()) {
      try {
        await processMusicFetchEnrichmentJob(db, {
          creatorProfileId: profile.id,
          spotifyUrl: spotifyUrlForEnrichment,
          dedupKey: buildInlineMusicFetchDedupKey(
            profile.id,
            params.spotifyArtistId
          ),
        });
      } catch (error) {
        void captureError(
          'MusicFetch enrichment inline processing failed on connect',
          error,
          {
            action: 'connectOnboardingSpotifyArtist',
            creatorProfileId: profile.id,
          }
        );
      }
    }

    void refreshFeaturedPlaylistFallbackCandidate({
      profileId: profile.id,
      usernameNormalized: profile.handle,
      artistName: params.artistName,
      artistSpotifyId: params.spotifyArtistId,
    });
  };

  const runSpotifyImport = async (): Promise<SpotifyImportResult> => {
    const fastImportOptions = isE2EFastOnboardingEnabled()
      ? {
          maxReleases: 1,
          maxTracksPerRelease: 6,
        }
      : {};

    return syncReleasesFromSpotify(profile.id, {
      includeTracks: params.includeTracks ?? true,
      ...fastImportOptions,
    });
  };

  try {
    const result = await runSpotifyImport();
    await finalizeSpotifyImport(result);

    return {
      success: result.success,
      importing: false,
      message: result.success
        ? 'Imported releases from Spotify.'
        : 'Spotify import finished with errors.',
      imported: result.imported,
      artistName: params.artistName,
      ...(claimProof.proofPending ? { proofPending: true } : {}),
    };
  } catch (error) {
    await markSpotifyImportFailed(profile.id);

    void captureError(
      'Spotify import failed during onboarding connect',
      error,
      {
        action: 'connectOnboardingSpotifyArtist',
        creatorProfileId: profile.id,
      }
    );

    return {
      success: false,
      importing: false,
      message: 'Spotify import failed.',
      imported: 0,
      artistName: params.artistName,
      ...(claimProof.proofPending ? { proofPending: true } : {}),
    };
  }
}
