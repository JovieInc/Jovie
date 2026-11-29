import * as Sentry from '@sentry/nextjs';
import { mapConcurrent } from '@/lib/utils/map-concurrent';
import { discoverLinksForRelease } from './discovery';
import { getReleasesForProfile } from './queries';

/**
 * Discover cross-platform links for imported releases
 */
export async function discoverLinksForReleases(
  creatorProfileId: string,
  market: string
): Promise<void> {
  const importedReleases = await getReleasesForProfile(creatorProfileId, {
    includeDrafts: true,
  });

  await mapConcurrent(importedReleases, 5, async release => {
    try {
      // Only count canonical/manual links as existing — search fallback URLs
      // should be upgraded to canonical links via ISRC/UPC discovery.
      const existingProviders = release.providerLinks
        .filter(l => {
          const meta = l.metadata as Record<string, unknown> | null;
          return meta?.discoveredFrom !== 'search_fallback';
        })
        .map(l => l.providerId);
      await discoverLinksForRelease(release.id, existingProviders, {
        skipExisting: true,
        storefront: market.toLowerCase(),
      });
    } catch (error) {
      // Don't fail the whole import if discovery fails
      Sentry.addBreadcrumb({
        category: 'spotify-import',
        message: `Discovery failed for ${release.title}`,
        level: 'debug',
        data: { releaseId: release.id, error },
      });
    }
  });
}
