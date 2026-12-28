import type { ReleaseWithProviders } from '@/lib/discography/queries';
import { catalogReleaseStatus } from '@/lib/discography/release-phase';
import { releaseZone } from '@/lib/discography/release-time';
import type { ProviderKey, ReleaseViewModel } from '@/lib/discography/types';
import { buildSmartLinkPath } from '@/lib/discography/utils';
import { VIDEO_PROVIDER_KEYS } from '@/lib/discography/video-providers';
import { mapProviderLinksToViewModel } from '@/lib/discography/view-models';
import { getCanvasStatusFromMetadata } from '@/lib/services/canvas/service';
import { toISOStringOrNull } from '@/lib/utils/date';

function extractGenres(metadata: Record<string, unknown> | null): string[] {
  if (!metadata) return [];

  const genreField =
    metadata.genres ??
    metadata.genre ??
    metadata.spotifyGenres ??
    metadata.spotify_genres;

  if (Array.isArray(genreField)) {
    return genreField.filter((g): g is string => typeof g === 'string');
  }

  if (typeof genreField === 'string') {
    return [genreField];
  }

  return [];
}

export function mapReleaseToViewModel(
  release: ReleaseWithProviders,
  _providerLabels: Record<ProviderKey, string>,
  profileId: string,
  profileHandle: string
): ReleaseViewModel {
  const slug = release.slug;
  const releaseDate = toISOStringOrNull(release.releaseDate) ?? undefined;

  return {
    profileId,
    id: release.id,
    title: release.title,
    artistNames: release.artistNames,
    releaseDate,
    songCountdown: release.metadata?.songCountdown === true,
    releaseTimeZone: releaseZone(release.metadata?.releaseTimeZone),
    status: catalogReleaseStatus(
      release.status,
      releaseDate,
      undefined,
      releaseZone(release.metadata?.releaseTimeZone)
    ),
    sourceType:
      release.sourceType === 'manual' ||
      release.sourceType === 'admin' ||
      release.sourceType === 'ingested'
        ? release.sourceType
        : 'ingested',
    revealDate: toISOStringOrNull(release.revealDate) ?? undefined,
    deletedAt: toISOStringOrNull(release.deletedAt) ?? undefined,
    artworkUrl: release.artworkUrl ?? undefined,
    slug,
    smartLinkPath: buildSmartLinkPath(profileHandle, slug),
    spotifyPopularity: release.spotifyPopularity,
    discoveryPending: release.discoveryPending,
    providers: mapProviderLinksToViewModel({
      providerLinks: release.providerLinks.filter(
        link =>
          link.sourceType === 'manual' ||
          link.metadata?.discoveredFrom !== 'search_fallback'
      ),
      profileHandle,
      slug,
    }),
    releaseType: release.releaseType,
    isExplicit: release.isExplicit,
    upc: release.upc,
    label: release.label,
    totalTracks: release.totalTracks,
    totalDurationMs: release.trackSummary?.totalDurationMs ?? null,
    primaryIsrc: release.trackSummary?.primaryIsrc ?? null,
    genres:
      release.genres && release.genres.length > 0
        ? release.genres
        : extractGenres(release.metadata),
    targetPlaylists: release.targetPlaylists ?? [],
    copyrightLine: release.copyrightLine ?? null,
    distributor: release.distributor ?? null,
    canvasStatus: getCanvasStatusFromMetadata(release.metadata),
    canvasVideoUrl:
      typeof (release.metadata as Record<string, unknown> | null)
        ?.canvasVideoUrl === 'string'
        ? ((release.metadata as Record<string, unknown>)
            .canvasVideoUrl as string)
        : null,
    originalArtworkUrl: (release.metadata as Record<string, unknown> | null)
      ?.originalArtworkUrl as string | undefined,
    hasVideoLinks: release.providerLinks.some(link =>
      (VIDEO_PROVIDER_KEYS as string[]).includes(link.providerId)
    ),
    lyrics:
      (
        release.metadata as Record<string, unknown> | null
      )?.lyrics?.toString() || undefined,
    previewUrl: release.trackSummary?.primaryPreviewUrl || null,
    previewVerification:
      release.trackSummary?.primaryPreviewVerification ?? undefined,
  };
}
