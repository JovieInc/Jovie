import type {
  ExtensionFlagsResponse,
  ExtensionSummaryResponse,
} from '@jovie/extension-contracts';

declare const chrome: ChromeGlobal | undefined;

const DEFAULT_API_BASE_URL = 'https://jov.ie';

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
  const storedValue =
    storage?.apiBaseUrl && typeof storage.apiBaseUrl === 'string'
      ? storage.apiBaseUrl
      : null;

  if (storedValue) return storedValue;

  if (activeTabUrl) {
    try {
      const url = new URL(activeTabUrl);
      if (
        url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.hostname.endsWith('.jov.ie')
      ) {
        return url.origin;
      }
    } catch {
      // Fall through to production default.
    }
  }

  return DEFAULT_API_BASE_URL;
}

export async function openSignIn(apiBaseUrl: string) {
  const signInUrl = new URL('/sign-in', apiBaseUrl);
  window.open(signInUrl.toString(), '_blank');
}

export async function fetchFlags(apiBaseUrl: string) {
  const response = await fetch(`${apiBaseUrl}/api/extension/flags`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Unable to load extension flags.');
  }

  return (await response.json()) as ExtensionFlagsResponse;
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
