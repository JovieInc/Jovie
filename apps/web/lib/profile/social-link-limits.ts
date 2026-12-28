import { BASE_URL } from '@/constants/domains';
import type { ProfileSocialLink } from '@/lib/services/profile/types';
import { toISOStringSafe } from '@/lib/utils/date';
import { detectPlatform } from '@/lib/utils/platform-detection';
import type { LegacySocialLink } from '@/types/db';

export const MAX_PROFILE_LINKS = 6;
export const MAX_MODE_LINKS = 4;
export const MAX_HEADER_SOCIAL_LINKS = 4;
export const MAX_WEBSITE_LINKS = 10;

export function websitePath(value: string) {
  const path = value?.slice(BASE_URL.length);
  return value?.startsWith(BASE_URL) && /^\/out\/w_[a-zA-Z0-9]{16}$/.test(path)
    ? path
    : null;
}

export function publicProfileLinks(
  artistId: string,
  rows: readonly ProfileSocialLink[]
): LegacySocialLink[] {
  return rows.flatMap(link => {
    const platform = (link.platform ?? '').toLowerCase();
    if (platform === 'website' && !websitePath(link.url)) return [];
    return [
      {
        id: link.id,
        artist_id: artistId,
        platform,
        displayText: link.displayText,
        url: link.url,
        clicks: link.clicks || 0,
        created_at: toISOStringSafe(link.createdAt),
      },
    ];
  });
}

export function getPublicWebsiteLinks(links: readonly LegacySocialLink[]) {
  return links
    .flatMap(link => {
      if (link.platform !== 'website' || link.is_visible === false) return [];
      const href = websitePath(link.url);
      return href
        ? [{ id: link.id, href, title: link.displayText || 'Website' }]
        : [];
    })
    .slice(0, MAX_WEBSITE_LINKS);
}

type LinkGroup = 'mode' | 'social' | null;

function getLinkGroup(link: { platform: string; url: string }): LinkGroup {
  const detected = detectPlatform(link.url);
  if (detected.platform.category === 'dsp') {
    return 'mode';
  }
  if (detected.platform.category === 'social') {
    return 'social';
  }
  return null;
}

export function applyPublicProfileLinkCaps(links: LegacySocialLink[]): {
  modeLinks: LegacySocialLink[];
  socialLinks: LegacySocialLink[];
} {
  const modeLinks: LegacySocialLink[] = [];
  const socialLinks: LegacySocialLink[] = [];

  const seenModePlatforms = new Set<string>();
  const seenSocialPlatforms = new Set<string>();

  for (const link of links) {
    const group = getLinkGroup(link);
    const detected = detectPlatform(link.url);
    const platformId = detected.platform.id;

    if (group === 'mode') {
      if (seenModePlatforms.has(platformId)) continue;
      seenModePlatforms.add(platformId);
      modeLinks.push(link);
      continue;
    }
    if (group === 'social') {
      if (seenSocialPlatforms.has(platformId)) continue;
      seenSocialPlatforms.add(platformId);
      socialLinks.push(link);
    }
  }

  const cappedModeLinks = modeLinks.slice(0, MAX_MODE_LINKS);
  const availableSocialSlots = Math.max(
    0,
    MAX_PROFILE_LINKS - cappedModeLinks.length
  );

  return {
    modeLinks: cappedModeLinks,
    socialLinks: socialLinks.slice(0, availableSocialSlots),
  };
}

export function capProfileLinkInputs<
  T extends { platform: string; url: string },
>(links: T[]): T[] {
  const withIndex = links.map((link, index) => ({ link, index }));
  const mode = withIndex.filter(({ link }) => getLinkGroup(link) === 'mode');
  // Social, website, earnings and custom links all share the non-mode
  // slots in payload order. Categories the profile editors offer — a
  // personal site, a linktree, a venmo handle — must survive the cap,
  // not be silently discarded by the save (JOV-14551).
  const nonMode = withIndex.filter(({ link }) => getLinkGroup(link) !== 'mode');

  const modeKeep = mode.slice(0, MAX_MODE_LINKS);
  const nonModeSlots = Math.max(0, MAX_PROFILE_LINKS - modeKeep.length);
  const nonModeKeep = nonMode.slice(0, nonModeSlots);

  const keep = new Set([...modeKeep, ...nonModeKeep].map(item => item.index));
  return links.filter((_, index) => keep.has(index));
}
