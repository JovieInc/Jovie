import { getRegistryEntry, PROVIDER_DOMAINS } from '@/lib/dsp-registry';
import { catalogUrlTarget } from './catalog-url';

export function httpsUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.username || url.password || url.port) {
      return null;
    }
    if (url.hostname === 'itunes.apple.com') {
      url.hostname = 'music.apple.com';
    }
    url.searchParams.delete('uo');
    url.searchParams.delete('at');
    url.searchParams.delete('app');
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Catalog verification and the listen page use different provider keys.
 * music.youtube.com is youtube_music on the listen page and youtube for a
 * watch URL. A watch URL must take the catalog key, or the verifier rejects
 * it before MusicBrainz is asked.
 */
export function catalogTrackProvider(value: string): string | null {
  const catalog = catalogUrlTarget(value);
  return catalog?.kind === 'track' ? catalog.provider : null;
}

export function providerForListenUrl(value: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const [provider, domains] of Object.entries(PROVIDER_DOMAINS)) {
    if (
      !domains.some(
        domain => hostname === domain || hostname.endsWith(`.${domain}`)
      )
    ) {
      continue;
    }
    if (getRegistryEntry(provider)?.showOnListenPage) return provider;
  }
  return null;
}

export function providerForExternalUrl(value: string): string | null {
  const url = new URL(value);
  return (
    Object.entries(PROVIDER_DOMAINS).find(
      ([provider, domains]) =>
        (provider !== 'youtube_shorts' ||
          url.pathname.startsWith('/shorts/')) &&
        domains.some(
          domain =>
            url.hostname === domain || url.hostname.endsWith(`.${domain}`)
        )
    )?.[0] ?? null
  );
}
