/**
 * Pure public-release eligibility predicate.
 *
 * This module is reachable from the public profile client island
 * (`profile-surface-state.ts` -> `release-visibility.ts`), so it must never
 * import `@/lib/db`, `drizzle-orm`, or anything else server-only. The SQL
 * twin of this predicate lives in `./public-release-eligibility.ts`.
 */
import { determineReleasePhase } from '@/lib/discography/release-phase';
import {
  isLibraryReleaseApprovedForPublic,
  type LibraryApprovalStatus,
} from '@/lib/library/approval-status';
import {
  isLibraryAssetVisibleOnProfile,
  type LibraryProfileVisibility,
} from '@/lib/library/profile-visibility';

type ReleaseDateInput = Date | string | null | undefined;

export interface PublicReleaseEligibilityInput {
  readonly releaseDate: ReleaseDateInput;
  readonly songCountdown?: boolean;
  readonly releaseTimeZone?: string;
  readonly revealDate?: ReleaseDateInput;
  readonly artworkUrl: string | null | undefined;
  readonly status?: string | null;
  readonly deletedAt?: Date | string | null;
  readonly hasProviderLinks?: boolean;
  readonly approvalStatus?: LibraryApprovalStatus | null;
  readonly profileVisibility?: LibraryProfileVisibility | null;
}

export function hasPublicReleaseArtwork(
  artworkUrl: string | null | undefined
): boolean {
  return typeof artworkUrl === 'string' && artworkUrl.trim().length > 0;
}

export function isPublicReleaseEligible(
  release: PublicReleaseEligibilityInput | null | undefined,
  now = new Date(),
  options: {
    readonly requireProviderLinks?: boolean;
    /** Phone shelf still shows a release with no picture (JOV-17949). */
    readonly requireArtwork?: boolean;
  } = {}
): boolean {
  return publicReleaseBlocker(release, now, options) === null;
}

export function publicReleaseBlocker(
  release: PublicReleaseEligibilityInput | null | undefined,
  now = new Date(),
  options: {
    readonly requireProviderLinks?: boolean;
    readonly requireArtwork?: boolean;
  } = {}
): string | null {
  if (!release || release.deletedAt) return 'Release unavailable';
  if (!isLibraryAssetVisibleOnProfile(release.profileVisibility))
    return 'Only people with the key can open it';
  if (release.status === 'draft') return 'Publish the draft first';
  if (
    release.approvalStatus !== undefined &&
    !isLibraryReleaseApprovedForPublic(release.approvalStatus)
  )
    return 'Needs approval';
  if (
    options.requireArtwork !== false &&
    !hasPublicReleaseArtwork(release.artworkUrl)
  )
    return 'Add a cover';
  const phase = determineReleasePhase(
    release.releaseDate,
    release.revealDate,
    now,
    release.releaseTimeZone,
    release.songCountdown
  );
  if (
    release.songCountdown &&
    phase !== 'mystery' &&
    !release.revealDate &&
    hasPublicReleaseArtwork(release.artworkUrl)
  )
    return null;
  if (options.requireProviderLinks && release.hasProviderLinks !== true)
    return 'Add a streaming link';
  if (phase !== 'mystery') return null;
  const date = release.releaseDate ? new Date(release.releaseDate) : null;
  if (!date || Number.isNaN(date.getTime())) return 'Set a release date';
  const reveal = release.revealDate ? new Date(release.revealDate) : null;
  return (
    'Opens ' +
    (reveal && reveal < date ? reveal : date).toISOString().slice(0, 10)
  );
}
