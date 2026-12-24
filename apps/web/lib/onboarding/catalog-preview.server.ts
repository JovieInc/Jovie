import 'server-only';

import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { spotifyClient } from '@/lib/spotify/client';
import { logger } from '@/lib/utils/logger';
import { spotifyArtistIdSchema } from '@/lib/validation/schemas/spotify';
import {
  buildOnboardingCatalogPreview,
  type CatalogPreviewSourceAlbum,
  ONBOARDING_CATALOG_PREVIEW_LIMIT,
  type OnboardingCatalogPreview,
  readFirstReleaseYear,
} from './catalog-preview';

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
    logger.warn('Onboarding catalog preview lookup failed', {
      error,
      spotifyArtistId,
    });
    return null;
  }
}
