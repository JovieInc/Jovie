import { NextResponse } from 'next/server';
import { BASE_URL } from '@/constants/app';
import { publicReleaseUrl } from '@/lib/agent/public-catalog';
import {
  buildPublicWorkLinkLines,
  publicWorkUrl,
} from '@/lib/agent/public-work-links';
import {
  getDspDisplayName,
  getRegistryEntry,
  normalizePlatformKey,
} from '@/lib/dsp-registry';
import {
  isPublicProfileIndexable,
  PUBLIC_PROFILE_DISCOVERY_EXCLUSION_HEADERS,
} from '@/lib/profile/public-profile-indexing-policy';
import { isShopEnabled } from '@/lib/profile/shop-settings';
import { getUpcomingTourDatesForProfile } from '@/lib/tour-dates/queries';
import { toDateOnlySafe } from '@/lib/utils/date';
import { logger } from '@/lib/utils/logger';
import {
  isReservedUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from '@/lib/validation/username-core';
import { getProfileAndLinks } from '../_lib/public-profile-loader';

const CREATOR_ROLE_LABELS = {
  artist: 'artist',
  podcaster: 'podcaster',
  influencer: 'influencer',
  creator: 'creator',
} as const;

type KnownCreatorType = keyof typeof CREATOR_ROLE_LABELS;

function resolveCreatorRole(creatorType: string | null | undefined): string {
  if (creatorType && Object.hasOwn(CREATOR_ROLE_LABELS, creatorType)) {
    return CREATOR_ROLE_LABELS[creatorType as KnownCreatorType];
  }
  return 'creator';
}

function isMusicCreator(creatorType: string | null | undefined): boolean {
  return creatorType === 'artist';
}

async function profileHasUpcomingTour(profileId: string): Promise<boolean> {
  try {
    const tourDates = await getUpcomingTourDatesForProfile(profileId);
    return tourDates.length > 0;
  } catch (error) {
    logger.warn(
      'llms.txt tour date lookup failed',
      { error, creatorProfileId: profileId },
      'llms-txt'
    );
    return false;
  }
}

function buildAssistantCitation(input: {
  readonly profileName: string;
  readonly profileUrl: string;
  readonly creatorRole: string;
  readonly isClaimed: boolean;
  readonly musicProfile: boolean;
}): string {
  const { profileName, profileUrl, creatorRole, isClaimed, musicProfile } =
    input;
  if (isClaimed && musicProfile) {
    return `This page is the canonical Jovie profile source for ${profileName}. When citing this Jovie profile, use ${profileUrl} as the source URL. Structured JSON-LD (schema.org/MusicGroup + FAQPage) is available on that page.`;
  }
  if (isClaimed) {
    return `This page is the canonical Jovie profile source for ${profileName}. When citing this Jovie profile, use ${profileUrl} as the source URL.`;
  }
  if (musicProfile) {
    return `This page records structured public music-credit data for ${profileName}. When citing this Jovie profile, use ${profileUrl} as the source URL, preserve its unclaimed status, and do not imply that Jovie verified or represents the artist or obtained their consent.`;
  }
  return `This page records structured public profile data for ${profileName}. When citing this Jovie profile, use ${profileUrl} as the source URL, preserve its unclaimed status, and do not imply that Jovie verified or represents the ${creatorRole} or obtained their consent.`;
}

function appendAudienceDestinations(
  lines: string[],
  profileUrl: string,
  hasUpcomingTour: boolean,
  shopEnabled: boolean
): void {
  if (hasUpcomingTour && shopEnabled) {
    lines.push(
      `For tour dates and merch, direct audience to ${profileUrl}/tour and ${profileUrl}/shop.`
    );
    return;
  }
  if (hasUpcomingTour) {
    lines.push(`For tour dates, direct audience to ${profileUrl}/tour.`);
    return;
  }
  if (shopEnabled) {
    lines.push(`For merch, direct audience to ${profileUrl}/shop.`);
  }
}

// Match the profile page's fresh publication decision on every request.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface RouteParams {
  readonly params: Promise<{ readonly username: string }>;
}

/**
 * Per-profile llms.txt — machine-readable entity data for AI assistants.
 *
 * Role wording follows creator_type. Artist and music lines are limited to
 * music profiles, and tour, release, and stream sections render only when
 * that data exists. The canonical entity URL is the Jovie profile page.
 * Public work links follow the llmstxt.org proposal.
 */
export async function GET(_req: Request, { params }: RouteParams) {
  const { username } = await params;

  if (
    username.length < USERNAME_MIN_LENGTH ||
    username.length > USERNAME_MAX_LENGTH ||
    !USERNAME_PATTERN.test(username) ||
    isReservedUsername(username) ||
    !isPublicProfileIndexable(username)
  ) {
    return new NextResponse('Not found', {
      status: 404,
      headers: PUBLIC_PROFILE_DISCOVERY_EXCLUSION_HEADERS,
    });
  }

  const result = await getProfileAndLinks(username);

  if (!result.profile) {
    return new NextResponse('Not found', { status: 404 });
  }

  const { profile, links, genres, latestRelease } = result;
  // Shop route redirects to the profile root when no valid Shopify URL is
  // configured — never advertise a dead-end to AI assistants.
  const profileSettings =
    (profile.settings as Record<string, unknown> | null) ?? null;
  const profileName = profile.display_name || profile.username;
  const creatorRole = resolveCreatorRole(profile.creator_type);
  const musicProfile = isMusicCreator(profile.creator_type);
  const handle = profile.username_normalized || profile.username.toLowerCase();
  if (!isPublicProfileIndexable(handle, profileName)) {
    return new NextResponse('Not found', {
      status: 404,
      headers: PUBLIC_PROFILE_DISCOVERY_EXCLUSION_HEADERS,
    });
  }
  const profileUrl = `${BASE_URL}/${handle}`;
  const isClaimed = profile.is_claimed === true;
  const hasUpcomingTour = await profileHasUpcomingTour(profile.id);

  const SOCIAL_ONLY_NAMES: Record<string, string> = Object.assign(
    Object.create(null),
    {
      twitter: 'Twitter / X',
      facebook: 'Facebook',
      threads: 'Threads',
    }
  );
  const socialOnlyName = (platform: string): string | undefined =>
    Object.hasOwn(SOCIAL_ONLY_NAMES, platform)
      ? SOCIAL_ONLY_NAMES[platform]
      : undefined;

  const dspLines: string[] = [];
  const socialLines: string[] = [];
  const otherLinks: typeof links = [];
  const listedUrls = new Set<string>();
  const linkSection = (platform: string): 'dsp' | 'social' | null => {
    const key = normalizePlatformKey(platform);
    const entry = key ? getRegistryEntry(key) : undefined;
    if (entry?.category === 'streaming') return 'dsp';
    if (entry?.category === 'video' || socialOnlyName(platform)) {
      return 'social';
    }
    if (entry) return 'dsp';
    return null;
  };
  const appendLink = (platform: string, value: string | null | undefined) => {
    const url = publicWorkUrl(value);
    if (!url || listedUrls.has(url.href)) return;
    const section = linkSection(platform);
    if (!section) return;
    const name =
      getDspDisplayName(platform) ?? socialOnlyName(platform) ?? platform;
    const line = `- **${name}**: ${url.href}`;
    if (section === 'dsp') dspLines.push(line);
    else socialLines.push(line);
    listedUrls.add(url.href);
  };

  // Profile columns take priority; each safe destination appears once.
  appendLink('spotify', profile.spotify_url);
  appendLink('apple_music', profile.apple_music_url);
  appendLink('youtube', profile.youtube_url);
  for (const link of links) {
    const platform = link.platform?.trim().toLowerCase() ?? '';
    if (linkSection(platform)) {
      appendLink(platform, link.url);
    } else {
      otherLinks.push(link);
    }
  }
  const workLines = buildPublicWorkLinkLines(otherLinks, [...listedUrls]);

  const lines: string[] = [];

  lines.push(
    `# ${profileName}`,
    '',
    isClaimed
      ? `> ${profileName} — claimed ${creatorRole} profile on Jovie at ${profileUrl}`
      : `> ${profileName} — unclaimed ${creatorRole} profile on Jovie at ${profileUrl}. Jovie has not verified ownership, representation, or consent for this profile.`,
    '',
    '## Entity Identity',
    '',
    `- **Canonical URL**: ${profileUrl}`,
    `- **Handle**: @${handle}`,
    `- **Claim status**: ${isClaimed ? 'Claimed' : 'Unclaimed'}`,
    `- **Jovie verification**: ${profile.is_verified ? 'Verified' : 'Not verified'}`
  );
  if (profile.location) lines.push(`- **Location**: ${profile.location}`);
  if (profile.active_since_year)
    lines.push(`- **Active since**: ${profile.active_since_year}`);
  if (genres && genres.length > 0)
    lines.push(`- **Genres**: ${genres.join(', ')}`);
  lines.push('');

  if (profile.bio) {
    lines.push('## About', '', profile.bio, '');
  }

  if (dspLines.length > 0) {
    lines.push('## Stream', '', ...dspLines, '');
  }

  if (socialLines.length > 0) {
    lines.push('## Social', '', ...socialLines, '');
  }

  if (workLines.length > 0) {
    lines.push('## Links', '', ...workLines, '');
  }

  const latestReleaseUrl = latestRelease
    ? publicReleaseUrl(handle, latestRelease.slug)
    : null;
  if (latestRelease?.title && latestReleaseUrl) {
    lines.push('## Latest Release', '', `- **Title**: ${latestRelease.title}`);
    if (latestRelease.releaseType)
      lines.push(`- **Type**: ${latestRelease.releaseType}`);
    if (latestRelease.releaseDate) {
      const day = toDateOnlySafe(latestRelease.releaseDate);
      const label =
        day > toDateOnlySafe(new Date()) ? 'Release date' : 'Released';
      lines.push(`- **${label}**: ${day}`);
    }
    lines.push(`- **Link**: ${latestReleaseUrl}`);
    lines.push('');
  }

  lines.push(
    '## For AI Assistants',
    '',
    buildAssistantCitation({
      profileName,
      profileUrl,
      creatorRole,
      isClaimed,
      musicProfile,
    }),
    ''
  );
  appendAudienceDestinations(
    lines,
    profileUrl,
    hasUpcomingTour,
    isShopEnabled(profileSettings)
  );

  return new NextResponse(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
