/**
 * Social Platform Flow
 *
 * Handles ingestion for social platform URLs (Instagram, TikTok, YouTube, etc.)
 * that create minimal profiles with a single link.
 *
 * Extracted to reduce cognitive complexity of the creator-ingest route.
 */

import { and, eq, max } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { admitCreatorUsername } from '@/lib/canonical/creator-username';
import type { DbOrTransaction } from '@/lib/db';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureWarning } from '@/lib/error-tracking';
import { calculateAndStoreFitScore } from '@/lib/fit-scoring';
import type { SpotifyArtistData } from '@/lib/ingestion/flows/spotify-integration';
import { buildThemeWithProfileAccent } from '@/lib/profile/profile-theme.server';
import { profilePublication } from '@/lib/profile/publication';
import { generateClaimTokenPair } from '@/lib/security/claim-token';
import { logger } from '@/lib/utils/logger';
import { evaluateProfileQuality } from './profile-quality-gate';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

// Music platforms that should have empty link display text by default
const MUSIC_PLATFORMS = [
  'spotify',
  'apple_music',
  'soundcloud',
  'tidal',
] as const;

/**
 * Existing profile data for social platform handling
 */
export interface ExistingProfileData {
  id: string;
  isClaimed: boolean | null;
  usernameNormalized: string;
}

/**
 * Context for social platform ingestion
 */
export interface SocialPlatformContext {
  handle: string;
  normalizedHandle: string;
  platformId: string;
  platformName: string;
  normalizedUrl: string;
  spotifyArtistName: string | null;
  /** Full Spotify metadata when available (avatar, genres, followers, etc.) */
  spotifyData: SpotifyArtistData | null;
}

/**
 * Determine the display text for a social link based on platform type
 */
export function getLinkDisplayText(
  platformId: string,
  platformName: string,
  customName?: string | null
): string {
  if (customName) return customName;
  const isMusicPlatform = MUSIC_PLATFORMS.includes(
    platformId as (typeof MUSIC_PLATFORMS)[number]
  );
  return isMusicPlatform ? '' : platformName;
}

/**
 * Idempotently add a social link to a creator profile
 */
async function addSocialLinkIdempotent(
  tx: DbOrTransaction,
  creatorProfileId: string,
  platform: string,
  url: string,
  title: string
): Promise<boolean> {
  const [existingLink] = await tx
    .select({ id: socialLinks.id })
    .from(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, creatorProfileId),
        eq(socialLinks.platform, platform),
        eq(socialLinks.url, url)
      )
    )
    .limit(1);

  if (existingLink) return false;

  const [result] = await tx
    .select({ maxOrder: max(socialLinks.sortOrder) })
    .from(socialLinks)
    .where(eq(socialLinks.creatorProfileId, creatorProfileId));

  const nextSortOrder = (result?.maxOrder ?? -1) + 1;

  await tx.insert(socialLinks).values({
    creatorProfileId,
    platform,
    platformType: platform,
    url,
    displayText: title,
    sortOrder: nextSortOrder,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return true;
}

/**
 * Handle adding a link to an existing unclaimed profile
 */
export async function handleExistingUnclaimedProfile(
  tx: DbOrTransaction,
  existing: ExistingProfileData,
  context: SocialPlatformContext
): Promise<NextResponse> {
  const { platformId, platformName, normalizedUrl, spotifyArtistName } =
    context;

  const linkDisplayText = getLinkDisplayText(
    platformId,
    platformName,
    spotifyArtistName
  );

  try {
    const linkAdded = await addSocialLinkIdempotent(
      tx,
      existing.id,
      platformId,
      normalizedUrl,
      linkDisplayText
    );

    if (linkAdded) {
      logger.info('Added link to existing unclaimed profile', {
        profileId: existing.id,
        platform: platformId,
        url: normalizedUrl,
      });
    } else {
      logger.info('Link already exists on unclaimed profile', {
        profileId: existing.id,
        platform: platformId,
        url: normalizedUrl,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        profile: {
          id: existing.id,
          username: existing.usernameNormalized,
          usernameNormalized: existing.usernameNormalized,
        },
        links: linkAdded ? 1 : 0,
        note: linkAdded
          ? 'Added link to existing unclaimed profile'
          : 'Link already exists on profile',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (linkError) {
    logger.warn('Failed to add link to existing profile', {
      profileId: existing.id,
      error: linkError,
    });
    await captureWarning('Failed to add link to existing profile', linkError, {
      profileId: existing.id,
      platform: platformId,
    });

    return NextResponse.json(
      {
        ok: true,
        profile: {
          id: existing.id,
          username: existing.usernameNormalized,
          usernameNormalized: existing.usernameNormalized,
        },
        links: 0,
        warning: 'Profile exists but failed to add link',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * Create a new profile with the social link
 */
export async function createNewSocialProfile(
  tx: DbOrTransaction,
  finalHandle: string,
  context: SocialPlatformContext
): Promise<NextResponse> {
  const {
    handle,
    platformId,
    platformName,
    normalizedUrl,
    spotifyArtistName,
    spotifyData,
  } = context;

  // JOV-5922: the value about to become `creator_profiles.username` must
  // satisfy the versioned semantic contract. An implausible handle (serialized
  // list, URL, delimiter-joined candidates, whitespace fragment) is rejected
  // here with provenance — never coerced or written to canon.
  const admission = admitCreatorUsername(finalHandle, {
    producer: 'ingestion.social-platform',
    source: platformId,
    confidence: 'observed',
  });
  if (admission.status !== 'accepted' || !admission.canonical) {
    await captureWarning(
      'Quarantined implausible username at canonical write boundary',
      new Error(admission.rejections.map(r => r.code).join(', ')),
      {
        platform: platformId,
        rejections: admission.rejections.map(r => r.code),
        contractVersion: admission.contractVersion,
      }
    );
    return NextResponse.json(
      {
        error: 'Invalid username',
        details:
          'The resolved username failed the canonical username contract and was quarantined.',
      },
      { status: 422, headers: NO_STORE_HEADERS }
    );
  }
  const canonicalHandle = admission.canonical;

  const {
    token: claimToken,
    tokenHash: claimTokenHash,
    expiresAt: claimTokenExpiresAt,
  } = await generateClaimTokenPair();

  // For Spotify artist IDs, use the fetched artist name if available
  const displayName =
    spotifyArtistName ||
    (handle.startsWith('artist_') && platformId === 'spotify'
      ? platformName
      : handle);

  const qualityResult = evaluateProfileQuality({
    displayName,
    avatarUrl: spotifyData?.imageUrl ?? null,
    linkCount: 1, // Social profiles always create exactly one link
  });
  const theme = await buildThemeWithProfileAccent({
    existingTheme: null,
    sourceUrl: spotifyData?.imageUrl ?? null,
  });

  const [created] = await tx
    .insert(creatorProfiles)
    .values({
      creatorType: 'creator',
      username: canonicalHandle,
      usernameNormalized: canonicalHandle,
      displayName,
      avatarUrl: spotifyData?.imageUrl ?? null,
      bio: spotifyData?.bio ?? null,
      spotifyId: spotifyData?.spotifyId ?? null,
      spotifyUrl: spotifyData?.spotifyUrl ?? null,
      genres: spotifyData?.genres ?? null,
      spotifyFollowers: spotifyData?.followerCount ?? null,
      spotifyPopularity: spotifyData?.popularity ?? null,
      ...(await profilePublication({
        current: null,
        eligible: qualityResult.isPublic,
      })),
      isVerified: false,
      isFeatured: false,
      marketingOptOut: false,
      isClaimed: false,
      claimToken: claimTokenHash,
      claimTokenExpiresAt,
      settings: {},
      theme,
      ingestionStatus: 'idle',
      ingestionSourcePlatform: platformId,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning({
      id: creatorProfiles.id,
      username: creatorProfiles.username,
      usernameNormalized: creatorProfiles.usernameNormalized,
    });

  if (!created) {
    return NextResponse.json(
      { error: 'Failed to create creator profile' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!qualityResult.isPublic) {
    logger.info('New social profile quarantined by quality gate', {
      profileId: created.id,
      handle: finalHandle,
      platform: platformId,
      reasons: qualityResult.quarantineReasons,
    });
  }

  await invalidateProfileCache(created.usernameNormalized);

  // Add the social link
  const linkDisplayText = getLinkDisplayText(
    platformId,
    platformName,
    spotifyArtistName
  );

  try {
    await addSocialLinkIdempotent(
      tx,
      created.id,
      platformId,
      normalizedUrl,
      linkDisplayText
    );
  } catch (linkError) {
    logger.warn('Failed to add link to new profile', {
      profileId: created.id,
      error: linkError,
    });
    await captureWarning('Failed to add link to new profile', linkError, {
      profileId: created.id,
      platform: platformId,
    });

    // Quarantine the profile if link insert failed — a public profile
    // with zero links violates the quality gate invariant
    if (qualityResult.isPublic) {
      await tx
        .update(creatorProfiles)
        .set({ isPublic: false, updatedAt: new Date() })
        .where(eq(creatorProfiles.id, created.id));
      logger.info('Profile quarantined after link insert failure', {
        profileId: created.id,
        handle: finalHandle,
      });
    }
  }

  // Calculate fit score
  try {
    await calculateAndStoreFitScore(tx, created.id);
  } catch (fitScoreError) {
    logger.warn('Fit score calculation failed', {
      profileId: created.id,
      error:
        fitScoreError instanceof Error
          ? fitScoreError.message
          : 'Unknown error',
    });
  }

  logger.info('Creator profile created from social URL', {
    profileId: created.id,
    handle: created.username,
    platform: platformId,
    sourceUrl: normalizedUrl,
  });

  return NextResponse.json(
    {
      ok: true,
      profile: {
        id: created.id,
        username: created.username,
        usernameNormalized: created.usernameNormalized,
        claimToken,
      },
      links: 1,
      platform: platformName,
      quarantined: !qualityResult.isPublic,
      quarantineReasons:
        qualityResult.quarantineReasons.length > 0
          ? qualityResult.quarantineReasons
          : undefined,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
