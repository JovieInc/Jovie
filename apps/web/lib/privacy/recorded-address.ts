/**
 * The only form in which a visitor's page address or referrer may be recorded.
 *
 * Some pages carry a private value in their address: a share code in the path
 * (`/drop/[token]`) or a token in the query string. Recorders (visit capture,
 * the profile pixel) must pass addresses through here in the browser and again
 * on the server, because an old tab or a direct request skips the browser step.
 *
 * Pure module: safe in client, edge and Node code.
 *
 * Guard: tests/unit/privacy/recorded-address-routes.test.ts fails when a route
 * with a dynamic segment is missing from RECORDED_ROUTES. Routes under /app are
 * left out: every one needs sign-in, so an id there opens nothing by itself.
 */

/**
 * `redact`: record the route pattern, never the value.
 * `keep`: the address is public, or names a record that still needs sign-in.
 */
export const RECORDED_ROUTES: Readonly<Record<string, 'redact' | 'keep'>> = {
  '/claim/[token]': 'redact',
  '/claim/agent/[draftId]': 'redact',
  '/claim/start': 'keep',
  '/claim/why': 'keep',
  '/content-preview/[versionId]': 'redact',
  '/drop/[token]': 'redact',
  '/engineering/preview/[slug]': 'redact',
  '/go/[id]': 'redact',
  '/investor-portal/[slug]': 'redact',
  '/investor-portal/deck/[...path]': 'redact',
  '/investor-portal/events': 'keep',
  '/investor-portal/respond': 'keep',
  '/l/[code]': 'redact',
  '/l/[code]/claim': 'redact',
  '/out/[id]': 'redact',
  '/p/[token]': 'redact',
  '/playlists/draft/[token]': 'redact',
  '/s/[code]': 'redact',
  '/v/[token]': 'redact',

  '/.well-known/agent-skills/[name]/SKILL.md': 'keep',
  '/.well-known/oauth-protected-resource/api/mcp/[username]': 'keep',
  '/a/[handle]/[slug]': 'keep',
  '/alternatives/[slug]': 'keep',
  '/artists/[artistId]': 'keep',
  '/blog/[slug]': 'keep',
  '/blog/authors/[username]': 'keep',
  '/blog/category/[slug]': 'keep',
  '/changelog/[version]': 'keep',
  '/compare/[slug]': 'keep',
  '/demo/showcase/[surface]': 'keep',
  '/engineering/[slug]': 'keep',
  '/hud/wiki/[...slug]': 'keep',
  '/playlists/[slug]': 'keep',
  '/playlists/genre/[genre]': 'keep',
  '/playlists/mood/[mood]': 'keep',
  '/r/[slug]': 'keep',
  '/r/isrc/[isrc]': 'keep',
  '/renders/[state]': 'keep',
  '/renders/onboarding/[surface]': 'keep',
  '/renders/surfaces/[surface]': 'keep',
  '/solutions/[audience]': 'keep',

  '/[username]': 'keep',
  '/[username]/[...slug]': 'keep',
  '/[username]/[slug]': 'keep',
  '/[username]/[slug]/[trackSlug]': 'keep',
  '/[username]/[slug]/download': 'keep',
  '/[username]/[slug]/opengraph-image': 'keep',
  '/[username]/[slug]/sounds': 'keep',
  '/[username]/about': 'keep',
  '/[username]/alerts': 'keep',
  '/[username]/claim': 'keep',
  '/[username]/contact': 'keep',
  '/[username]/feed.xml': 'keep',
  '/[username]/llms.txt': 'keep',
  '/[username]/merch/[cardId]': 'keep',
  '/[username]/notifications': 'keep',
  '/[username]/opengraph-image': 'keep',
  '/[username]/pay': 'keep',
  '/[username]/profile-miss': 'keep',
  '/[username]/profile-mode-render/[profileMode]/[marker]': 'keep',
  '/[username]/s/[platform]': 'keep',
  '/[username]/shop': 'keep',
  '/[username]/tip/thank-you': 'keep',
};

/** Query names that never carry a private value. Everything else is dropped. */
const RECORDED_QUERY_NAMES: ReadonlySet<string> = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'mode',
  'source',
  'plan',
  'interval',
  'intent',
  'claim_id',
  'run_id',
  'candidate_id',
  'offer_version',
]);

const AD_CLICK_QUERY_NAMES: ReadonlySet<string> = new Set([
  'fbclid',
  'gbraid',
  'gclid',
  'ttclid',
  'wbraid',
]);

const PLACEHOLDER_ORIGIN = 'https://address.invalid';

const isDynamic = (segment: string) => segment.startsWith('[');
const splitPath = (path: string) => path.split('/').filter(Boolean);

const REDACTED_PATTERNS = Object.entries(RECORDED_ROUTES)
  .filter(([, rule]) => rule === 'redact')
  .map(([pattern]) => splitPath(pattern))
  .sort((a, b) => literalCount(b) - literalCount(a) || b.length - a.length);

const KEPT_LITERAL_PATHS: ReadonlySet<string> = new Set(
  Object.entries(RECORDED_ROUTES)
    .filter(([pattern, rule]) => rule === 'keep' && !pattern.includes('['))
    .map(([pattern]) => pattern)
);

function literalCount(pattern: readonly string[]): number {
  return pattern.filter(segment => !isDynamic(segment)).length;
}

/** Decodes until stable, so double-encoding cannot hide a private route. */
function decodeSegment(segment: string): string {
  let value = segment;
  try {
    let decoded = decodeURIComponent(value);
    while (decoded !== value) {
      value = decoded;
      decoded = decodeURIComponent(value);
    }
  } catch {
    // Broken encoding: match on what decoded so far.
  }
  return value.toLowerCase();
}

/** Drops `;params`, spaces and trailing dots, as in `/drop./x`. */
function plainSegment(segment: string): string {
  let value = (segment.split(';', 1)[0] ?? '').trim();
  while (value.endsWith('.')) value = value.slice(0, -1).trimEnd();
  return value;
}

/**
 * Prefix match, so a code followed by an unknown extra segment is still
 * caught. Case and percent-encoding are ignored: a mistyped address renders
 * the 404 page, which records visits too.
 */
function recordedPathname(pathname: string): string {
  const segments = splitPath(pathname).flatMap(segment =>
    splitPath(decodeSegment(segment)).map(plainSegment)
  );
  if (KEPT_LITERAL_PATHS.has(`/${segments.join('/')}`)) return pathname;
  const pattern = REDACTED_PATTERNS.find(
    candidate =>
      candidate.length <= segments.length &&
      candidate.every(
        (segment, index) => isDynamic(segment) || segment === segments[index]
      )
  );
  return pattern ? `/${pattern.join('/')}` : pathname;
}

function recordedSearch(search: string, keepAdClickIds: boolean): string {
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter(pair => {
      const [name = '', value = ''] = pair.split('=', 2);
      if (name === 'claim') return value === '1';
      return (
        RECORDED_QUERY_NAMES.has(name) ||
        (keepAdClickIds && AD_CLICK_QUERY_NAMES.has(name))
      );
    });
  return kept.length > 0 ? `?${kept.join('&')}` : '';
}

/**
 * Reduce a path or full URL to what may be recorded. A path stays a path and a
 * full URL keeps its origin. Returns undefined when it cannot be read.
 */
export function toRecordedAddress(
  address: string | null | undefined,
  options: { readonly keepAdClickIds?: boolean } = {}
): string | undefined {
  if (!address) return undefined;
  const isAbsolute = /^https?:\/\//i.test(address);
  if (!isAbsolute && !address.startsWith('/')) return undefined;
  try {
    const url = new URL(
      isAbsolute ? address : `${PLACEHOLDER_ORIGIN}${address}`
    );
    const recorded =
      recordedPathname(url.pathname) +
      recordedSearch(url.search, options.keepAdClickIds ?? false);
    return isAbsolute ? `${url.origin}${recorded}` : recorded;
  } catch {
    return undefined;
  }
}

/** The referring site or app only, in the form browsers send cross-origin. */
export function toRecordedReferrer(
  referrer: string | null | undefined
): string | undefined {
  if (!referrer || !/^(https?|android-app):\/\//i.test(referrer)) {
    return undefined;
  }
  try {
    const { protocol, host } = new URL(referrer);
    if (!host) return undefined;
    const site = `${protocol}//${host}`;
    return referrer === site ? referrer : `${site}/`;
  } catch {
    return undefined;
  }
}
