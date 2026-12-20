import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const ROUTES_FILE = 'docs/metrics/golden-path-routes.json';
const STEPS_SOURCE = 'apps/web/lib/ovie/certifications/golden-path-status.ts';
const STATIC_SEGMENTS_SOURCE =
  'apps/web/lib/routing/static-top-level-route-segments.ts';
const API = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;
const METHOD = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const USERNAME = /^[a-z0-9._-]+$/;

export type StepRoutes = {
  pages: string[];
  apis: string[];
  lab: { path: string; type?: string } | null;
  labBlocker?: string;
};
export type RouteMap = { steps: Record<string, StepRoutes> };
export type Transaction = { method: string | null; path: string };

export function goldenPathSteps(source = readFileSync(STEPS_SOURCE, 'utf8')) {
  const list = /export const GOLDEN_PATH_STEPS = \[([^\]]*)\]/.exec(
    source
  )?.[1];
  if (!list) throw new Error(`GOLDEN_PATH_STEPS not found in ${STEPS_SOURCE}`);
  return [...list.matchAll(/'([a-z-]+)'/g)].map(match => match[1]);
}

/** Top-level segments that are real routes, never a `[username]` profile. */
export function staticSegments(
  source = readFileSync(STATIC_SEGMENTS_SOURCE, 'utf8')
): ReadonlySet<string> {
  const list =
    /STATIC_TOP_LEVEL_ROUTE_SEGMENTS[^=]*=\s*new Set\(\[([^\]]*)\]/.exec(
      source
    )?.[1];
  if (!list)
    throw new Error(`Static segments not found in ${STATIC_SEGMENTS_SOURCE}`);
  return new Set([...list.matchAll(/'([^']+)'/g)].map(match => match[1]));
}

export function validateRoutes(map: RouteMap, steps = goldenPathSteps()) {
  const keys = Object.keys(map.steps ?? {});
  if (keys.join() !== steps.join()) {
    throw new Error(
      `Route map steps [${keys}] must equal GOLDEN_PATH_STEPS [${steps}]`
    );
  }
  for (const [step, routes] of Object.entries(map.steps)) {
    const pagesOk =
      routes.pages.length > 0 &&
      routes.pages.every(page => /^\/\S*$/.test(page));
    if (!pagesOk || !routes.apis.every(api => API.test(api))) {
      throw new Error(`Invalid routes for ${step}`);
    }
    if (!routes.lab && !routes.labBlocker) {
      throw new Error(`${step} needs a lab path or a labBlocker`);
    }
  }
  return map;
}

export function loadRoutes(path = ROUTES_FILE) {
  return validateRoutes(JSON.parse(readFileSync(path, 'utf8')));
}

/** Path of a URL or route: no origin, query, hash, route groups or trailing slash. */
export function normalizePath(raw: string) {
  let path = raw.trim();
  try {
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
  } catch {
    return null;
  }
  path = path.split(/[?#]/)[0].replace(/\/\([^/)]+\)(?=\/|$)/g, '');
  if (!path.startsWith('/')) return null;
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/**
 * A Sentry culprit or transaction as method + path. Route-shaped values
 * (`GET /x`, `/x`) parse; empty, `middleware GET` and non-route culprits
 * return null so the caller falls back to the event's transaction or URL.
 */
export function parseTransaction(
  raw: string | null | undefined
): Transaction | null {
  const parts = (raw ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    const path = normalizePath(parts[0]);
    return path ? { method: null, path } : null;
  }
  if (parts.length === 2 && METHOD.test(parts[0])) {
    const path = normalizePath(parts[1]);
    return path ? { method: parts[0], path } : null;
  }
  return null;
}

function routeMatches(
  route: string,
  path: string,
  statics: ReadonlySet<string>
) {
  const want = route.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return false;
  return want.every((segment, index) => {
    const value = got[index];
    if (segment === value) return true;
    if (!/^\[[^\]]+\]$/.test(segment) || !value) return false;
    if (segment === '[username]' && index === 1) {
      const handle = value.toLowerCase();
      return USERNAME.test(handle) && !statics.has(handle);
    }
    return true;
  });
}

/** Whether a transaction hits one of a step's page or API routes. */
export function stepMatches(
  routes: StepRoutes,
  transaction: Transaction,
  statics: ReadonlySet<string>
) {
  const pages = routes.pages.map(page => ({ method: 'GET', path: page }));
  const apis = routes.apis.map(api => {
    const [method, path] = api.split(' ');
    return { method, path };
  });
  return [...pages, ...apis].some(
    route =>
      (transaction.method === null
        ? pages.includes(route)
        : transaction.method === route.method) &&
      routeMatches(route.path, transaction.path, statics)
  );
}

/** A route map may gain routes and lab paths, never lose or change them. */
export function guardRoutes(next: RouteMap, previous?: RouteMap) {
  validateRoutes(next);
  if (!previous) return;
  for (const [step, before] of Object.entries(previous.steps)) {
    const now = next.steps[step];
    if (!now) throw new Error(`Route map dropped ${step}`);
    for (const kind of ['pages', 'apis'] as const) {
      const missing = before[kind].filter(route => !now[kind].includes(route));
      if (missing.length) {
        throw new Error(
          `Route map removed ${step} ${kind}: ${missing.join(', ')}`
        );
      }
    }
    if (before.lab && JSON.stringify(before.lab) !== JSON.stringify(now.lab)) {
      throw new Error(`Route map changed the ${step} lab path`);
    }
  }
}

export function argValue(argv: string[], name: string) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

/**
 * The committed file at an explicit base, or undefined when the base has no
 * such file. No default: HEAD^1 would let a second commit hide a loosened
 * baseline.
 */
export function baseVersion(
  file: string,
  base: string | undefined,
  git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim()
) {
  if (!base) {
    throw new Error(
      '--guard needs --base <ref>, e.g. --base "$(git merge-base origin/main HEAD)"'
    );
  }
  const commit = git('rev-parse', '--verify', `${base}^{commit}`);
  return git('ls-tree', '--name-only', commit, '--', file)
    ? JSON.parse(git('show', `${commit}:${file}`))
    : undefined;
}
