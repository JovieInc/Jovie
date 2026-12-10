import type {
  ExtensionDiscoverySuggestion,
  ExtensionFlagsResponse,
  ExtensionSessionStatusResponse,
  ExtensionSummaryResponse,
} from '@jovie/extension-contracts';
import {
  buildSpotifyArtistStartPath,
  parseSpotifyArtistUrl,
} from '../../../packages/extension-contracts/spotify-artist.js';

declare const chrome: ChromeGlobal | undefined;

export const DEFAULT_API_BASE_URL = 'https://jov.ie';

function allowlistedOrigin(value: string, originOnly: boolean) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (originOnly && (url.pathname !== '/' || url.search || url.hash)) {
      return null;
    }

    const firstParty =
      url.protocol === 'https:' &&
      (url.origin === DEFAULT_API_BASE_URL ||
        url.origin === 'https://staging.jov.ie');
    const loopback =
      /^http:\/\/(?:localhost|127\.0\.0\.1):\d+(?:[/?#]|$)/i.test(value.trim());
    return firstParty || loopback ? url.origin : null;
  } catch {
    return null;
  }
}

export async function resolveActiveTab() {
  const tabs =
    (await chrome?.tabs?.query({
      active: true,
      currentWindow: true,
    })) ?? [];

  return tabs[0] ?? null;
}

export async function resolveApiBaseUrl(activeTabUrl: string | null) {
  const storage = await chrome?.storage?.local.get('apiBaseUrl');
  const override = storage?.apiBaseUrl;
  const value = override === undefined ? activeTabUrl : override;
  return (
    (typeof value === 'string' &&
      allowlistedOrigin(value, override !== undefined)) ||
    DEFAULT_API_BASE_URL
  );
}

export async function openSignIn(apiBaseUrl: string) {
  const signInUrl = new URL('/sign-in', apiBaseUrl);
  window.open(signInUrl.toString(), '_blank', 'noopener,noreferrer');
}

export function getTabArtist(tabUrl: string | null) {
  return tabUrl ? parseSpotifyArtistUrl(new URL(tabUrl)) : null;
}

export function spotifyArtistHandoffUrl(
  apiBaseUrl: string,
  artistUrl: string,
  artistName: string
): string | null {
  const origin = allowlistedOrigin(apiBaseUrl, true);
  const path = buildSpotifyArtistStartPath(artistUrl, artistName);
  return origin && path ? new URL(path, origin).href : null;
}

export function reviewedSpotifyArtistHandoffUrl(
  artist: ExtensionDiscoverySuggestion,
  tabUrl: string | null,
  origin: string
) {
  const tabArtist = getTabArtist(tabUrl);
  if (
    !tabArtist ||
    tabArtist.artistId !== artist.artistId ||
    tabArtist.artistUrl !== artist.artistUrl ||
    typeof artist.artistName !== 'string' ||
    typeof artist.hasProfile !== 'boolean'
  ) {
    return null;
  }
  return spotifyArtistHandoffUrl(origin, artist.artistUrl, artist.artistName);
}

export async function fetchFlags(apiBaseUrl: string) {
  const response = await fetch(`${apiBaseUrl}/api/extension/flags`, {
    credentials: 'include',
    redirect: 'error',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error('Unable to load extension flags.');
  }

  return (await response.json()) as ExtensionFlagsResponse;
}

export async function fetchSessionStatus(apiBaseUrl: string) {
  const response = await fetch(`${apiBaseUrl}/api/extension/session/status`, {
    credentials: 'include',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('Unable to load your Jovie profile status.');
  }

  return (await response.json()) as ExtensionSessionStatusResponse;
}

export function getAuthenticatedSubject(flags: ExtensionFlagsResponse) {
  if (!flags.signedIn) return null;

  return typeof flags.subject === 'string' && flags.subject.length > 0
    ? flags.subject
    : null;
}

export async function fetchSummary(
  apiBaseUrl: string,
  currentTab: { url: string | null; title: string | null }
) {
  if (!currentTab.url) return null;

  const url = new URL(`${apiBaseUrl}/api/extension/summary`);
  url.searchParams.set('url', currentTab.url);

  if (currentTab.title) {
    url.searchParams.set('title', currentTab.title);
  }

  const response = await fetch(url.toString(), {
    credentials: 'include',
    redirect: 'error',
    cache: 'no-store',
  });

  if (response.status === 401) {
    return 'signed_out' as const;
  }

  if (!response.ok) {
    throw new Error('Unable to load extension context.');
  }

  return (await response.json()) as ExtensionSummaryResponse;
}

const OPTIONAL_ORIGIN_DOMAINS = [
  {
    hosts: ['distrokid.com'],
    origins: ['https://distrokid.com/*', 'https://*.distrokid.com/*'],
  },
  {
    hosts: ['workstation.awal.com', 'awal.com'],
    origins: ['https://workstation.awal.com/*', 'https://*.awal.com/*'],
  },
  {
    hosts: ['app.kosignmusic.com', 'kosignmusic.com'],
    origins: ['https://app.kosignmusic.com/*', 'https://*.kosignmusic.com/*'],
  },
] as const;

function getOptionalOriginsForUrl(tabUrl: string | null) {
  if (!tabUrl) return [];

  try {
    const url = new URL(tabUrl);
    const host = url.hostname.toLowerCase();

    for (const domain of OPTIONAL_ORIGIN_DOMAINS) {
      if (domain.hosts.some(h => host === h || host.endsWith(`.${h}`))) {
        return [...domain.origins];
      }
    }
  } catch {
    return [];
  }

  return [];
}

export async function hasDomainPermission(tabUrl: string | null) {
  const origins = getOptionalOriginsForUrl(tabUrl);
  if (origins.length === 0) return true;

  return (await chrome?.permissions?.contains({ origins })) ?? false;
}

export async function requestDomainPermission(tabUrl: string | null) {
  const origins = getOptionalOriginsForUrl(tabUrl);
  if (origins.length === 0) return true;

  return (await chrome?.permissions?.request({ origins })) ?? false;
}
