const HOMEPAGE_COMPOSITION =
  'apps/web/components/homepage/HomepageEditorial.tsx';
const DESIGN_PREFIXES = [
  'apps/web/app/(marketing)/',
  'apps/web/app/(home)/',
  'apps/web/components/marketing/',
  'apps/web/components/homepage/',
  'apps/web/data/marketing/',
];

export const CLAIM_MARKER_PREFIX = '<!-- work-claim-key:';

export function normalizePath(path) {
  let raw = String(path || '')
    .trim()
    .replaceAll('\\', '/');
  while (raw.startsWith('./')) raw = raw.slice(2);
  return raw.replace(/^\/+/, '');
}

export function isMarketingSurfacePath(path) {
  const normalized = normalizePath(path);
  return DESIGN_PREFIXES.some(prefix => normalized.startsWith(prefix));
}

export function primaryKeyForPaths(paths) {
  const keys = keysForPaths(paths);
  return keys[0] ?? null;
}

export function keysForPaths(paths) {
  const keys = [];
  const seen = new Set();
  for (const raw of paths || []) {
    const key = keyForPath(normalizePath(raw));
    if (key && !seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

function keyForPath(path) {
  if (!path) return null;
  if (
    path === HOMEPAGE_COMPOSITION ||
    path.startsWith('apps/web/app/(home)/')
  ) {
    return 'marketing:home:composition';
  }
  let match = path.match(/^apps\/web\/app\/\(marketing\)\/([^/]+)\/page\.tsx$/);
  if (match) return `marketing:route:${match[1]}`;
  match = path.match(/^apps\/web\/components\/homepage\/([^/]+)\.tsx$/);
  if (match) {
    return match[1] === 'HomepageEditorial.tsx'
      ? 'marketing:home:composition'
      : `marketing:home:section:${match[1]}`;
  }
  match = path.match(/^apps\/web\/components\/marketing\/([^/]+)\.tsx$/);
  if (match) return `marketing:section:${match[1]}`;
  match = path.match(/^apps\/web\/app\/\(marketing\)\/([^/]+)\//);
  if (match) return `marketing:route:${match[1]}`;
  if (DESIGN_PREFIXES.some(prefix => path.startsWith(prefix))) {
    const parts = path.split('/');
    return parts.length >= 3
      ? `marketing:path:${parts.slice(-3).join(':')}`
      : `marketing:path:${path}`;
  }
  return null;
}

export function markerForKey(key) {
  const safe = String(key || '').trim();
  return safe ? `${CLAIM_MARKER_PREFIX}${safe} -->` : '';
}

/** Embed claim-key marker and pr-open / wip-gate context from changed paths. */
export function publicationClaimContext(paths, body) {
  const claimKey = primaryKeyForPaths(paths);
  const marketingSurface = (paths || []).some(isMarketingSurfacePath);
  const claimKeyPath =
    (paths || []).find(p => isMarketingSurfacePath(p)) ?? paths?.[0] ?? null;
  const stamped =
    claimKey && !String(body || '').includes('work-claim-key:')
      ? `${String(body || '').trimEnd()}\n\n${markerForKey(claimKey)}\n`
      : body;
  return { body: stamped, claimKey, claimKeyPath, marketingSurface };
}

const LINEAR_KEY = /(?<![A-Za-z0-9])((?:JOV|LYB|SYM)-[1-9]\d*)(?![A-Za-z0-9])/i;
export const LINEAR_MARKER_PREFIX = '<!-- linear-claim-key:';

/**
 * The Linear key a new PR claims (JOV-17473): an explicit --linear-key, else the branch, else
 * the title. Prose mentions in the body are references, not claims. '' means none was found.
 * @param {{ explicit?: string, branch?: string, title?: string }} source
 */
export function linearClaimKey({ explicit, branch, title } = {}) {
  for (const text of [explicit, branch, title]) {
    const found = String(text || '').match(LINEAR_KEY);
    if (found) return found[1].toUpperCase();
  }
  return '';
}

/** Stamp the claimed Linear key so pr_wip.py counts this PR as its holder. */
export function stampLinearKey(body, key) {
  const text = String(body || '');
  if (!key || text.includes(LINEAR_MARKER_PREFIX)) return text;
  return `${text.trimEnd()}\n\n${LINEAR_MARKER_PREFIX} ${key} -->\n`;
}
