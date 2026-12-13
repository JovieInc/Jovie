/**
 * Canonical cassette keys (JOV-0000 / Phase 2A harness).
 *
 * One request has exactly one key: `v1:<provider>:sha256:<hex>`. The hash
 * covers the method, the lower-cased host, the path and the sorted query
 * pairs, with volatile tracking parameters removed. Identity-bearing query
 * parameters (`country`, `storefront`, `market`, `entity`, `limit`, `fmt`,
 * `q`, `isrc`, `upc`) are never normalized away: `country=us` and
 * `country=gb` must be different cassettes, because territory divergence is
 * exactly what the corpus tests.
 */

import { createHash } from 'node:crypto';

export const CASSETTE_KEY_PREFIX = 'v1';

/** Tracking noise: never part of the request identity. */
export const VOLATILE_QUERY_PARAMS: readonly string[] = [
  'si',
  'uo',
  'at',
  'app',
  'nd',
  '_t',
];

const PROVIDER_HOSTS: readonly (readonly [RegExp, string])[] = [
  [/(?:^|\.)spotify\.com$/, 'spotify'],
  [/(?:^|\.)(?:music|itunes)\.apple\.com$|(?:^|\.)apple\.co$/, 'apple'],
  [/(?:^|\.)deezer\.com$/, 'deezer'],
  [/(?:^|\.)musicbrainz\.org$/, 'musicbrainz'],
];

/** Known provider segment for a URL, else `host:<host>`. */
export function providerForUrl(href: string): string {
  let host: string;
  try {
    host = new URL(href).hostname.toLowerCase();
  } catch {
    return 'host:invalid';
  }
  for (const [pattern, provider] of PROVIDER_HOSTS) {
    if (pattern.test(host)) return provider;
  }
  return `host:${host}`;
}

function stripVolatile(params: URLSearchParams): string[] {
  const pairs: string[] = [];
  for (const [rawKey, value] of params) {
    const key = rawKey.toLowerCase();
    if (VOLATILE_QUERY_PARAMS.includes(key)) continue;
    pairs.push(`${key}=${value}`);
  }
  return pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function normalizedPath(url: URL): string {
  // Providers differ only by a trailing slash; the path is identity.
  return url.pathname === '' ? '/' : url.pathname;
}

function normalizedHost(url: URL): string {
  const host = url.hostname.toLowerCase();
  // `:443`/`:80` are the scheme's default and carry no identity.
  const defaultPort =
    (url.protocol === 'https:' && url.port === '443') ||
    (url.protocol === 'http:' && url.port === '80');
  return defaultPort || !url.port ? host : `${host}:${url.port}`;
}

function bodyDigest(body: unknown): string {
  if (body === undefined || body === null) return '';
  const text =
    typeof body === 'string'
      ? body
      : body instanceof Uint8Array
        ? Buffer.from(body).toString('utf8')
        : String(body);
  return createHash('sha256').update(text).digest('hex');
}

export interface CanonicalRequestParts {
  readonly provider: string;
  readonly method: string;
  readonly host: string;
  readonly path: string;
  readonly query: readonly string[];
  readonly bodySha256: string;
  readonly material: string;
}

/** The exact material a key hashes, exposed so a miss can be reproduced. */
export function canonicalRequestParts(input: {
  readonly url: string;
  readonly method?: string;
  readonly body?: unknown;
}): CanonicalRequestParts {
  const method = (input.method ?? 'GET').toUpperCase();
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new TypeError(`Cassette key: not an absolute URL: ${input.url}`);
  }
  const query = stripVolatile(url.searchParams);
  const host = normalizedHost(url);
  const path = normalizedPath(url);
  const bodySha256 = bodyDigest(input.body);
  const material = [method, host, path, query.join('&'), bodySha256].join('\n');
  return {
    provider: providerForUrl(input.url),
    method,
    host,
    path,
    query,
    bodySha256,
    material,
  };
}

/** `v1:<provider>:sha256:<hex>` for a method + absolute URL + optional body. */
export function cassetteKey(input: {
  readonly url: string;
  readonly method?: string;
  readonly body?: unknown;
}): string {
  const parts = canonicalRequestParts(input);
  const digest = createHash('sha256').update(parts.material).digest('hex');
  return `${CASSETTE_KEY_PREFIX}:${parts.provider}:sha256:${digest}`;
}

/** Short file-name form: `spotify__<first 12 hex>`. */
export function cassetteFileName(key: string): string {
  const [prefix, provider, algo, digest = ''] = key.split(':');
  if (prefix !== CASSETTE_KEY_PREFIX || algo !== 'sha256') {
    throw new TypeError(`Cassette key: unexpected shape ${key}`);
  }
  return `${provider.replace(/[^a-z0-9.-]+/g, '-')}__${digest.slice(0, 12)}`;
}
