/**
 * The artist's own page as the upgrade screens show it (JOV-17982): the same
 * identity and releases the live page renders, plus the one next step that is
 * most useful right after paying. Pure, so both screens and their fixtures
 * share it.
 */
import type { PublicRelease } from '@/components/features/profile/releases/types';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-artist';
import type { Artist } from '@/types/db';

export interface UpgradePreviewArtist {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly bio: string | null;
  readonly isVerified: boolean;
}

export interface UpgradePreview {
  readonly artist: UpgradePreviewArtist;
  readonly releases: readonly PublicRelease[];
}

export interface UpgradeNextStep {
  readonly kind: 'countdown' | 'page';
  readonly label: string;
  readonly href: string;
  /** The artist's own page, the fallback and second step. */
  readonly pageHref: string;
}

/** Releases the preview lists; the live page shows more below the fold. */
export const UPGRADE_PREVIEW_RELEASE_LIMIT = 6;

export function previewArtistName(artist: UpgradePreviewArtist): string {
  return artist.displayName.trim() || artist.username;
}

/** The live page renderer reads the legacy Artist shape. */
export function toPreviewArtistRecord(artist: UpgradePreviewArtist): Artist {
  return {
    id: artist.id,
    owner_user_id: 'upgrade-preview-owner',
    handle: artist.username,
    spotify_id: '',
    name: previewArtistName(artist),
    image_url: artist.avatarUrl ?? undefined,
    tagline: artist.bio ?? undefined,
    theme: {},
    settings: {},
    published: true,
    is_verified: artist.isVerified,
    is_featured: false,
    marketing_opt_out: false,
    created_at: new Date(0).toISOString(),
  };
}

/** The soonest release dated after `now`, which has a live countdown page. */
export function findUpcomingRelease(
  releases: readonly PublicRelease[],
  now: number
): PublicRelease | null {
  let next: PublicRelease | null = null;
  let nextAt = Number.POSITIVE_INFINITY;
  for (const release of releases) {
    if (!release.releaseDate || !release.slug) continue;
    const at = Date.parse(release.releaseDate);
    if (Number.isNaN(at) || at <= now || at >= nextAt) continue;
    next = release;
    nextAt = at;
  }
  return next;
}

/**
 * After paying: the countdown page when a release is coming, otherwise the
 * artist's page. Null when there is no page to open yet.
 */
export function resolveUpgradeNextStep(
  preview: UpgradePreview | null,
  now: number
): UpgradeNextStep | null {
  const username = preview?.artist.username;
  if (!preview || !username) return null;
  const pageHref = `/${username}`;
  const upcoming = findUpcomingRelease(preview.releases, now);
  if (upcoming) {
    return {
      kind: 'countdown',
      label: 'Open Countdown Page',
      href: `${pageHref}/${upcoming.slug}`,
      pageHref,
    };
  }
  return { kind: 'page', label: 'Open Page', href: pageHref, pageHref };
}

/** The demo artist (JOV-17950), for fixtures, stories and pictures only. */
export const DEMO_UPGRADE_PREVIEW: UpgradePreview = {
  artist: {
    id: '11111111-1111-4111-8111-111111111111',
    username: INTERNAL_DJ_DEMO_PERSONA.profile.handle,
    displayName: INTERNAL_DJ_DEMO_PERSONA.profile.displayName,
    avatarUrl: INTERNAL_DJ_DEMO_PERSONA.profile.avatarSrc,
    bio: INTERNAL_DJ_DEMO_PERSONA.profile.bio,
    isVerified: false,
  },
  releases: [...INTERNAL_DJ_DEMO_PERSONA.releases]
    .filter(release => release.releaseType !== 'music_video')
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
    .slice(0, UPGRADE_PREVIEW_RELEASE_LIMIT)
    .map(release => ({
      id: release.id,
      title: release.title,
      slug: release.slug,
      releaseType: release.releaseType,
      releaseDate: release.releaseDate,
      artworkUrl: release.artworkUrl,
      artistNames: [INTERNAL_DJ_DEMO_PERSONA.profile.displayName],
    })),
};
