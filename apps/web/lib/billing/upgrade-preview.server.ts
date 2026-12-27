import 'server-only';

import type { PublicRelease } from '@/components/features/profile/releases/types';
import { getReleasesForProfileLite } from '@/lib/discography/queries';
import { captureWarning } from '@/lib/error-tracking';
import {
  UPGRADE_PREVIEW_RELEASE_LIMIT,
  type UpgradePreview,
  type UpgradePreviewArtist,
} from './upgrade-preview';

interface PreviewProfileRow {
  readonly id: string | null;
  readonly username?: string | null;
  readonly displayName?: string | null;
  readonly avatarUrl?: string | null;
  readonly bio?: string | null;
  readonly isVerified?: boolean | null;
}

/**
 * The artist's own page for the upgrade screens: the same public release list
 * the live page reads (newest first), cut to what the preview shows. A failed
 * read keeps the identity and drops the list rather than blocking checkout.
 */
export async function loadUpgradePreview(
  profile: PreviewProfileRow | null | undefined,
  fallbackReleases: readonly PublicRelease[] = []
): Promise<UpgradePreview | null> {
  if (!profile?.id || !profile.username) return null;
  const artist: UpgradePreviewArtist = {
    id: profile.id,
    username: profile.username,
    displayName: profile.displayName ?? '',
    avatarUrl: profile.avatarUrl ?? null,
    bio: profile.bio ?? null,
    isVerified: profile.isVerified === true,
  };
  let releases: PublicRelease[] = [];
  try {
    // Checkout can precede approval. Never seed the fan cache with a
    // private artist’s empty release list while the catalog is being linked.
    const rows = await getReleasesForProfileLite(profile.id);
    releases = rows.map(row => ({
      id: row.id,
      title: row.title,
      slug: row.slug ?? '',
      releaseType: row.releaseType,
      releaseDate: row.releaseDate,
      artworkUrl: row.artworkUrl,
      artistNames: row.artistNames,
      previewUrl: row.primaryPreviewUrl ?? null,
    }));
  } catch (error) {
    await captureWarning('Upgrade preview releases failed to load', error, {
      route: 'upgrade-preview',
    });
  }
  const list = releases.length > 0 ? releases : [...fallbackReleases];
  return {
    artist,
    releases: list.slice(0, UPGRADE_PREVIEW_RELEASE_LIMIT),
  };
}
