import { platformDisplayName } from './presence-labels';

interface Account {
  platform: string;
  handle: string | null;
  url: string | null;
}

interface Link {
  url: string;
  platform: string;
  state: string;
  isActive: boolean | null;
  sourcePlatform: string | null;
  evidence: { signals?: string[] } | null;
}

function pageUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

// Only username routes. Display text, channel IDs, resource paths and DSP
// slugs are not proof that two accounts have the same handle.
function socialHandle(value: string | null) {
  if (!value) return null;
  const href = pageUrl(value);
  if (!href) return null;
  const { hostname, pathname } = new URL(href);
  const host = hostname.replace(/^www\./, '');
  const match = /^\/(@?)([\w.-]+)$/.exec(pathname);
  if (!match) return null;
  if (['tiktok.com', 'youtube.com'].includes(host) && !match[1]) return null;
  if (
    ![
      'instagram.com',
      'tiktok.com',
      'youtube.com',
      'x.com',
      'twitter.com',
      'soundcloud.com',
    ].includes(host)
  )
    return null;
  const name = match[2].toLowerCase();
  return [
    'home',
    'explore',
    'reels',
    'p',
    'search',
    'share',
    'settings',
    'intent',
    'music',
    'login',
  ].includes(name)
    ? null
    : name;
}

export function identityEvidenceFor(
  accounts: readonly Account[],
  links: readonly Link[],
  artistName: string | null
) {
  const owned = [
    ...accounts,
    ...links
      .filter(link => link.state === 'active' && link.isActive)
      .map(link => ({ ...link, handle: null })),
  ];
  const handles = new Map<string, string>();
  for (const account of owned) {
    const handle =
      socialHandle(account.url) ??
      account.handle?.trim().replace(/^@/, '').toLowerCase();
    if (handle) handles.set(handle, account.platform);
  }
  const fromChannel = new Set(
    links
      .filter(
        link =>
          link.state !== 'rejected' &&
          link.sourcePlatform === 'youtube' &&
          link.evidence?.signals?.includes('youtube_about_link') &&
          link.evidence.signals.includes('youtube_official_artist') &&
          owned.some(account => account.platform === 'youtube')
      )
      .map(link => pageUrl(link.url))
  );

  return (
    page: {
      url: string;
      displayName: string | null;
      qualificationStatus: string;
    },
    sources: ReadonlySet<string> | undefined
  ) => {
    const url = pageUrl(page.url);
    const handle = socialHandle(page.url);
    const platform = handle && handles.get(handle);
    if (page.qualificationStatus === 'suggested') {
      if (url && fromChannel.has(url))
        return {
          settled: true,
          reason: 'Your official YouTube channel links to this page.',
        };
      if (platform)
        return {
          settled: true,
          reason: `@${handle} matches your connected ${platformDisplayName(platform)} account.`,
        };
    }
    if (page.qualificationStatus === 'conflicting')
      return {
        settled: false,
        reason:
          'This page was flagged as an uncertain match. Check the name and handle before confirming.',
      };
    if (
      artistName?.trim() &&
      page.displayName?.trim().toLowerCase() === artistName.trim().toLowerCase()
    )
      return {
        settled: false,
        reason:
          'The name matches your artist name. Your connected accounts haven’t confirmed this page.',
      };
    if (sources?.has('identity_link'))
      return {
        settled: false,
        reason:
          'A music directory lists this page for your artist profile. Your connected accounts haven’t confirmed it.',
      };
    if (sources?.has('dsp_match'))
      return {
        settled: false,
        reason: 'This page appears in your music catalog matches.',
      };
    if (sources?.has('social_link'))
      return {
        settled: false,
        reason: 'This link appears on your Jovie profile.',
      };
    return { settled: false, reason: null };
  };
}
