import 'server-only';

import type { z } from 'zod';
import { catalogUrlTarget } from './catalog-url';
import { type InHouseQuery, resolveInHouse } from './in-house';
import { createDefaultInHouseSources } from './in-house-sources';
import { projectPublicMusic } from './public-projection';
import { musicResolveSchema } from './public-schemas';
import { scheduleResolveParity } from './resolve-parity.server';

export { musicResolveOutputSchema, musicResolveSchema } from './public-schemas';

export function musicResolveQuery(
  input: z.infer<typeof musicResolveSchema>
): InHouseQuery | null {
  const { kind, artist, territory } = input;
  const value = input.input;
  const market = territory?.toUpperCase();
  if (kind === 'artist' && (artist || territory)) return null;
  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.username || url.password || url.port || url.protocol !== 'https:')
      return null;
    return kind === 'artist'
      ? { kind, url: url.href }
      : kind === 'track'
        ? { kind, url: url.href, territory: market }
        : { kind, url: url.href, territory: market };
  }
  // Reject URL-like inputs rather than searching credentials, schemes, or hosts as names.
  if (/^[a-z][a-z0-9+.-]*:|^[^\s]+\.[a-z]{2,}(?:\/|$)/i.test(value))
    return null;
  if (kind === 'artist') {
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
      ? { kind, mbid: value.toLowerCase() }
      : value.length <= 200
        ? { kind, name: value }
        : null;
  }
  const isrc = value.replace(/-/g, '').toUpperCase();
  if (kind === 'track' && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc))
    return { kind, isrc, territory: market };
  if (kind === 'album' && /^\d{12,14}$/.test(value))
    return { kind, upc: value, territory: market };
  if (!artist && kind === 'track')
    return { kind, text: value, territory: market, choicesOnly: true };
  if (!artist) return null;
  return kind === 'track'
    ? { kind, artist, title: value, territory: market }
    : { kind, artist, title: value, territory: market };
}

/**
 * A DSP URL family without a catalog verifier is unsupported input, not a
 * retryable outage. Only track and album reads verify provider URLs directly;
 * artist reads keep their own name and identifier ladder. A verifiable URL
 * asked for the wrong kind still reaches the resolver, which answers no_match.
 */
export function isUnsupportedCatalogInput(
  input: Pick<z.infer<typeof musicResolveSchema>, 'kind' | 'input'>
): boolean {
  if (input.kind === 'artist') return false;
  if (!/^https?:\/\//i.test(input.input)) return false;
  return catalogUrlTarget(input.input) === null;
}

export async function resolvePublicMusic(
  input: z.infer<typeof musicResolveSchema>,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const query = musicResolveQuery(input);
  if (!query) return { error: { code: 'INVALID_INPUT', retryable: false } };
  if (isUnsupportedCatalogInput(input))
    return { error: { code: 'UNSUPPORTED_INPUT', retryable: false } };
  if (signal?.aborted)
    return { error: { code: 'CANCELLED', retryable: false } };
  const result = await resolveInHouse(
    query,
    createDefaultInHouseSources(signal)
  );
  if (signal?.aborted)
    return { error: { code: 'CANCELLED', retryable: false } };
  if (result.status === 'unsupported')
    return { error: { code: 'UNSUPPORTED_INPUT', retryable: false } };
  if (result.status === 'upstream_error')
    return { error: { code: 'UPSTREAM_FAILURE', retryable: true } };
  scheduleResolveParity(
    result,
    ('territory' in query && query.territory) || 'US'
  );
  return projectPublicMusic(result);
}
