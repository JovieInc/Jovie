/**
 * Desktop profile hero (Tim, 2026-12-23, JOV-17937): people are circular,
 * artwork is square. A wide hero image is shown only when the profile has a
 * real wide banner; otherwise the hero is a small circular portrait beside
 * the name. A cropped portrait never stands in for a banner.
 */
export interface ProfileBannerImage {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

/** Narrowest source accepted as a banner (Spotify-style headers are wider than 2:1). */
export const PROFILE_BANNER_MIN_ASPECT = 2.5;
/** Smallest source width that stays sharp across the 1200px desktop container. */
export const PROFILE_BANNER_MIN_WIDTH = 1500;

export function resolveVerifiedProfileBanner(
  banner: ProfileBannerImage | null | undefined
): ProfileBannerImage | null {
  if (!banner) return null;
  const url = banner.url.trim();
  if (url.length === 0) return null;
  const { width, height } = banner;
  if (!Number.isFinite(width) || !Number.isFinite(height) || height <= 0) {
    return null;
  }
  if (width < PROFILE_BANNER_MIN_WIDTH) return null;
  if (width / height < PROFILE_BANNER_MIN_ASPECT) return null;
  return { url, width, height };
}
