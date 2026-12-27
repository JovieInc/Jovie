import 'server-only';
import { UPGRADE_PREVIEW_RELEASE_LIMIT } from '@/lib/billing/upgrade-preview';
import { loadUpgradePreview } from '@/lib/billing/upgrade-preview.server';
import {
  readClaimVerification,
  requiresClaimVerification,
} from '@/lib/claim/claim-verification';
import {
  type OnboardingCatalogPreview,
  toPreviewPublicReleases,
} from '@/lib/onboarding/catalog-preview';
import { resolveOnboardingCheckoutCatalog } from '@/lib/onboarding/catalog-preview.server';

function readStoredCatalogPreview(
  settings: unknown
): OnboardingCatalogPreview | null {
  if (!settings || typeof settings !== 'object') return null;
  const onboarding = (settings as Record<string, unknown>).onboarding;
  if (!onboarding || typeof onboarding !== 'object') return null;
  const preview = (onboarding as Record<string, unknown>).catalogPreview;
  if (!preview || typeof preview !== 'object') return null;
  const candidate = preview as { total?: unknown; releases?: unknown };
  if (
    typeof candidate.total !== 'number' ||
    !Array.isArray(candidate.releases)
  ) {
    return null;
  }
  return preview as OnboardingCatalogPreview;
}

type PreviewProfile = NonNullable<Parameters<typeof loadUpgradePreview>[0]> & {
  readonly settings?: unknown;
  readonly spotifyId?: string | null;
};

/** The live step and checkout show the same artist while the import finishes. */
export async function loadOnboardingPreview(
  profile: PreviewProfile | null | undefined
) {
  const preview = await loadUpgradePreview(profile);
  if (!preview || preview.releases.length || !profile) return preview;
  const held = readClaimVerification(profile.settings);
  const heldLowReachId =
    held && !requiresClaimVerification(held.reach.value)
      ? held.spotifyArtistId
      : null;
  const catalog = await resolveOnboardingCheckoutCatalog({
    storedCatalog: readStoredCatalogPreview(profile.settings),
    spotifyArtistId: profile.spotifyId ?? heldLowReachId,
  });
  return {
    ...preview,
    releases: toPreviewPublicReleases(catalog, preview.artist.displayName)
      .slice(0, UPGRADE_PREVIEW_RELEASE_LIMIT)
      // Catalog IDs are not published smart-link slugs.
      .map(release => ({ ...release, slug: '' })),
  };
}
