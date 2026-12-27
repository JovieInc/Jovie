import 'server-only';
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { invalidateSocialLinksCache } from '@/lib/cache/profile';
import type { DbOrTransaction } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  providerLinks,
  providers,
} from '@/lib/db/schema/content';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import { socialLinks } from '@/lib/db/schema/links';
import { slugify } from '@/lib/discography/slug-policy';
import { captureWarning } from '@/lib/error-tracking';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { scheduleAfter } from '@/lib/next/schedule-after';
import type { SpotifyTrack } from '@/lib/spotify';
import { spotifyClient } from '@/lib/spotify/client';
import { logger } from '@/lib/utils/logger';
import { spotifyArtistIdSchema } from '@/lib/validation/schemas/spotify';
import {
  buildOnboardingCatalogPreview,
  type CatalogPreviewSourceAlbum,
  ONBOARDING_CATALOG_PREVIEW_LIMIT,
  type OnboardingCatalogPreview,
  type OnboardingCatalogPreviewRelease,
  readFirstReleaseYear,
} from './catalog-preview';
import { parseSocialLinkInput } from './social-link-parse';

interface AlbumsPage {
  readonly items?: readonly CatalogPreviewSourceAlbum[];
  readonly total?: number;
}

/**
 * JOV-9758 kill switch: FEATURE_ONBOARDING_VALUE_BEFORE_PAYWALL=false turns
 * off the catalog preview and the onboarding catalog import.
 */
export function isValueBeforePaywallEnabled(): boolean {
  return isCodeFlagEnabled('ONBOARDING_VALUE_BEFORE_PAYWALL');
}

/**
 * Newest releases for the onboarding preview. Spotify lists albums before
 * singles, each newest first, so the first page of each group holds the
 * newest overall. Two bounded requests, no pagination. Never throws: a
 * failed lookup returns null and the preview falls back to identity only.
 */
/**
 * Checkout catalog: stored profile settings win over a live Spotify lookup, but
 * both respect FEATURE_ONBOARDING_VALUE_BEFORE_PAYWALL (JOV-9758).
 */
export async function resolveOnboardingCheckoutCatalog(params: {
  storedCatalog: OnboardingCatalogPreview | null;
  spotifyArtistId: string | null;
}): Promise<OnboardingCatalogPreview | null> {
  if (!isValueBeforePaywallEnabled()) return null;
  if (params.storedCatalog) return params.storedCatalog;
  if (params.spotifyArtistId) {
    return fetchOnboardingCatalogPreview(params.spotifyArtistId);
  }
  return null;
}

export async function fetchOnboardingCatalogPreview(
  spotifyArtistId: string
): Promise<OnboardingCatalogPreview | null> {
  if (!isValueBeforePaywallEnabled()) return null;
  if (!spotifyArtistIdSchema.safeParse(spotifyArtistId).success) return null;

  try {
    const requestPage = (group: string, limit: number, offset: number) =>
      spotifyClient.requestJson<AlbumsPage>(
        `/artists/${encodeURIComponent(spotifyArtistId)}/albums?${new URLSearchParams(
          {
            include_groups: group,
            limit: String(limit),
            offset: String(offset),
            market: 'US',
          }
        )}`
      );
    const groups = ['album', 'single'] as const;
    const pages = await Promise.all(
      groups.map(group =>
        requestPage(group, ONBOARDING_CATALOG_PREVIEW_LIMIT, 0)
      )
    );
    const albums = pages.flatMap(page => page.items ?? []);
    const total = pages.reduce(
      (sum, page) =>
        sum + (Number.isSafeInteger(page.total) ? Number(page.total) : 0),
      0
    );
    // Each group is newest first, so its last entry is its oldest. Without
    // both ends the year would be a guess, so it is left out.
    const oldest = await Promise.all(
      pages.map(async (page, index) => {
        const count = page.total ?? 0;
        return count > (page.items?.length ?? 0)
          ? ((await requestPage(groups[index], 1, count - 1)).items ?? [])
          : [];
      })
    ).catch(() => null);
    const firstReleaseYear = oldest
      ? readFirstReleaseYear([...albums, ...oldest.flat()])
      : null;
    return {
      ...buildOnboardingCatalogPreview(albums, total),
      ...(firstReleaseYear ? { firstReleaseYear } : {}),
    };
  } catch (error) {
    if (
      !(
        error &&
        typeof error === 'object' &&
        'status' in error &&
        error.status === 404
      )
    )
      void captureWarning(
        'Onboarding catalog preview lookup failed',
        undefined,
        { operation: 'onboarding/catalog-preview.server' }
      );

    logger.warn('Onboarding catalog preview lookup failed', {
      error,
      spotifyArtistId,
    });
    return null;
  }
}

export type PrivateAlbum = OnboardingCatalogPreviewRelease & {
  tracks?: readonly SpotifyTrack[];
};

// The caller locks the private profile. These copies must never reserve Work
// identities, create collaborator profiles, publish the page, or update an
// owner's work. They only become visible once `profilePublication` opens it.
export async function savePrivateCatalog(
  tx: DbOrTransaction,
  profileId: string,
  artistId: string,
  albums: readonly PrivateAlbum[],
  socialUrls?: readonly string[],
  handle?: string
) {
  if (socialUrls) {
    const links = [
      {
        platform: 'spotify',
        url: 'https://open.spotify.com/artist/' + encodeURIComponent(artistId),
      },
      ...socialUrls.flatMap(url => {
        const parsed = parseSocialLinkInput(url);
        return parsed.ok && parsed.platform !== 'spotify' ? [parsed] : [];
      }),
    ];
    await tx
      .insert(socialLinks)
      .values(
        links.map(({ platform, url }) => ({
          creatorProfileId: profileId,
          platform,
          platformType: platform === 'spotify' ? 'dsp' : 'social',
          url,
          sourceType: 'ingested' as const,
          sourcePlatform: 'onboarding',
          evidence: { sources: [artistId] },
        }))
      )
      .onConflictDoNothing();
    scheduleAfter(() => invalidateSocialLinksCache(profileId, handle));
  }
  if (!albums.length) return;
  const releases = albums.map(album => {
    const date = album.releaseDate ? new Date(album.releaseDate) : null;
    return {
      creatorProfileId: profileId,
      title: album.title,
      releaseType: album.releaseType,
      slug:
        (slugify(album.title, 35) || 'release') + '-' + slugify(album.id, 22),
      releaseDate: date && Number.isFinite(date.getTime()) ? date : null,
      artworkUrl: album.artworkUrl,
      totalTracks: album.tracks?.length ?? 0,
      sourceType: 'ingested' as const,
      metadata: { spotifyId: album.id, privateArtist: artistId },
    };
  });
  const created = await tx
    .insert(discogReleases)
    .values(releases)
    .onConflictDoNothing()
    .returning({ id: discogReleases.id, metadata: discogReleases.metadata });
  if (created.length)
    await tx
      .insert(providers)
      .values({
        id: 'spotify',
        displayName: 'Spotify',
        baseUrl: 'https://open.spotify.com',
      })
      .onConflictDoNothing();
  if (created.length)
    await tx.insert(providerLinks).values(
      created.map(row => ({
        releaseId: row.id,
        providerId: 'spotify',
        ownerType: 'release' as const,
        isPrimary: true,
        url:
          'https://open.spotify.com/album/' +
          encodeURIComponent(String(row.metadata?.spotifyId)),
        sourceType: 'ingested' as const,
      }))
    );
  // Same default as every other import: the songs show whenever the page does.
  // The page itself decides who sees it (`profilePublication`), so a held
  // artist's songs stay hidden. A choice the artist already made is kept.
  if (created.length)
    await tx
      .insert(libraryAssetApprovalStatuses)
      .values(
        created.map(row => ({
          creatorProfileId: profileId,
          assetId: row.id,
          itemKind: 'release',
          approvalStatus: 'approved' as const,
          profileVisibility: 'visible' as const,
        }))
      )
      .onConflictDoNothing();
  if (!albums.some(a => a.tracks?.length)) return;
  const saved = await tx
    .select({ id: discogReleases.id, metadata: discogReleases.metadata })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, profileId),
        drizzleSql`${discogReleases.metadata}->>'privateArtist' = ${artistId}`
      )
    );
  const ids = new Map(saved.map(r => [r.metadata?.spotifyId, r.id]));
  const tracks = albums.flatMap(a => {
    const releaseId = ids.get(a.id);
    return releaseId
      ? (a.tracks ?? []).map(track => ({ releaseId, track }))
      : [];
  });
  if (!tracks.length) return;
  // Keep each bulk write below Postgres' parameter limit even at Spotify's catalog cap.
  const batchSize = 500;
  for (let i = 0; i < tracks.length; i += batchSize) {
    await tx
      .insert(discogRecordings)
      .values(
        tracks.slice(i, i + batchSize).map(({ track }) => ({
          creatorProfileId: profileId,
          title: track.name,
          slug: slugify(track.name, 35) + '-' + slugify(track.id, 22),
          durationMs: track.duration_ms,
          isExplicit: track.explicit,
          sourceType: 'ingested' as const,
          metadata: { spotifyId: track.id, privateArtist: artistId },
        }))
      )
      .onConflictDoNothing();
  }
  const recordings = await tx
    .select({
      id: discogRecordings.id,
      metadata: discogRecordings.metadata,
      slug: discogRecordings.slug,
    })
    .from(discogRecordings)
    .where(
      and(
        eq(discogRecordings.creatorProfileId, profileId),
        drizzleSql`${discogRecordings.metadata}->>'privateArtist' = ${artistId}`
      )
    );
  const byId = new Map(recordings.map(r => [r.metadata?.spotifyId, r]));
  const appearances = tracks.flatMap(({ releaseId, track }) => {
    const recording = byId.get(track.id);
    return recording
      ? [
          {
            releaseId,
            recordingId: recording.id,
            slug: recording.slug,
            title: track.name,
            trackNumber: track.track_number,
            discNumber: track.disc_number,
            isExplicit: track.explicit,
            sourceType: 'ingested' as const,
            metadata: recording.metadata,
          },
        ]
      : [];
  });
  for (let i = 0; i < appearances.length; i += batchSize) {
    await tx
      .insert(discogReleaseTracks)
      .values(appearances.slice(i, i + batchSize))
      .onConflictDoNothing();
  }
  await tx
    .update(discogReleases)
    .set({
      totalTracks: drizzleSql<number>`(SELECT count(*)::int FROM ${discogReleaseTracks} WHERE ${discogReleaseTracks.releaseId} = ${discogReleases.id})`,
    })
    .where(
      and(
        eq(discogReleases.creatorProfileId, profileId),
        eq(discogReleases.sourceType, 'ingested'),
        eq(discogReleases.totalTracks, 0),
        drizzleSql`${discogReleases.metadata}->>'privateArtist' = ${artistId}`
      )
    );
}

export async function removePrivateCatalog(
  tx: DbOrTransaction,
  profileId: string,
  artistId: string,
  handle: string
) {
  await tx
    .delete(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, profileId),
        eq(socialLinks.sourceType, 'ingested'),
        eq(socialLinks.sourcePlatform, 'onboarding'),
        eq(socialLinks.version, 1),
        drizzleSql`${socialLinks.evidence}->'sources'->>0 = ${artistId}`
      )
    );
  await tx
    .delete(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, profileId),
        eq(discogReleases.sourceType, 'ingested'),
        drizzleSql`${discogReleases.metadata}->>'privateArtist' = ${artistId}`,
        eq(discogReleases.createdAt, discogReleases.updatedAt)
      )
    );
  await tx
    .delete(discogRecordings)
    .where(
      and(
        eq(discogRecordings.creatorProfileId, profileId),
        eq(discogRecordings.sourceType, 'ingested'),
        drizzleSql`${discogRecordings.metadata}->>'privateArtist' = ${artistId}`,
        eq(discogRecordings.createdAt, discogRecordings.updatedAt),
        drizzleSql`NOT EXISTS (SELECT 1 FROM ${discogReleaseTracks} WHERE ${discogReleaseTracks.recordingId} = ${discogRecordings.id})`
      )
    );
  scheduleAfter(() => invalidateSocialLinksCache(profileId, handle));
}
