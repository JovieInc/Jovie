import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ENDPOINT_FILE = /^(?:page|route)\.(?:jsx?|tsx?)$/u;

/**
 * Resolve which app route, if any, answers a URL path.
 *
 * Mirrors Next's App Router so a dead link reads as dead. Two precedence rules
 * make this behave: a literal segment beats a dynamic one (`/app/...` reaches
 * the real `app/` tree, never `[username]`), and a route group `(shell)` or
 * parallel slot `@modal` contributes no segment at all. `page.tsx` answers a
 * document and `route.ts` an API path, so both count as served.
 *
 * Each node is `{ endpoint, literals: Map, dynamic, catchAll, optionalCatchAll }`.
 */
function buildTree(appDir, node = newNode()) {
  const entries = readdirSync(appDir, { withFileTypes: true });
  if (entries.some(entry => entry.isFile() && ENDPOINT_FILE.test(entry.name)))
    node.endpoint = true;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const { name } = entry;
    const child = node.child(name);
    buildTree(path.join(appDir, name), child);
  }
  return node;
}

function newNode() {
  const node = {
    endpoint: false,
    literals: new Map(),
    dynamic: null,
    catchAll: null,
    optionalCatchAll: null,
  };
  node.child = name => {
    if (/^\[\[\.\.\.[^\]]+\]\]$/u.test(name))
      return (node.optionalCatchAll ??= newNode());
    if (/^\[\.\.\.[^\]]+\]$/u.test(name)) return (node.catchAll ??= newNode());
    if (/^\[[^\]]+\]$/u.test(name)) return (node.dynamic ??= newNode());
    if (name.startsWith('(') || name.startsWith('@')) return node;
    let literal = node.literals.get(name);
    if (!literal) node.literals.set(name, (literal = newNode()));
    return literal;
  };
  return node;
}

/**
 * True when some route under `node` can answer `parts` from `index` on.
 *
 * Segment precedence is strict, matching the App Router: a literal child wins
 * and does not fall back to a dynamic sibling. That is why
 * `/app/releases/<id>` is dead rather than answered by `[username]/[...slug]`
 * — the literal `app` directory matches, and nothing under `releases/[releaseId]`
 * answers the id, so the router 404s instead of trying another branch.
 */
function serves(node, parts, index) {
  if (index === parts.length) {
    // `[[...optional]]` matches zero segments; `[...rest]` needs at least one.
    return node.endpoint || Boolean(node.optionalCatchAll);
  }
  // A literal branch is absolute: once it matches, the router commits to it and
  // never falls back to `[username]/[...slug]`. That is what makes
  // `/app/releases/<id>` dead while the public catch-all stays reachable.
  const literal = node.literals.get(parts[index]);
  if (literal) return serves(literal, parts, index + 1);
  // Dynamic siblings do backtrack, so `/[username]/[...slug]` still answers a
  // deep profile URL that `/[username]/[slug]/[trackSlug]` cannot complete.
  if (node.dynamic && serves(node.dynamic, parts, index + 1)) return true;
  return Boolean(node.catchAll) || Boolean(node.optionalCatchAll);
}

/**
 * Build the live app's route index.
 *
 * Returns a predicate so callers never hold the tree, and so a checkout without
 * an app tree reads as "no opinion" rather than "everything is dead".
 *
 * @param {string} repoRoot
 * @returns {(pathname: string) => boolean}
 */
export function buildAppRouteIndex(repoRoot) {
  const appDir = path.join(repoRoot, 'apps/web/app');
  if (!existsSync(appDir)) return () => true;
  const tree = buildTree(appDir);
  return pathname => {
    const parts = String(pathname ?? '')
      .split('/')
      .filter(Boolean);
    return serves(tree, parts, 0);
  };
}

function sameOrigin(url, baseUrl) {
  try {
    const actual = new URL(url);
    return (
      /^https?:$/u.test(actual.protocol) &&
      actual.origin === new URL(baseUrl ?? 'http://127.0.0.1').origin
    );
  } catch {
    return false;
  }
}

/**
 * A first-party non-2xx on a URL no app route can serve.
 *
 * Deliberately narrow. A route that exists may legitimately answer 401, 403 or
 * 404 for an optional entity, and a third-party beacon is never ours to judge;
 * failing on every non-2xx would turn unrelated traffic into red builds. A path
 * with no page and no route behind it is a dead internal link — the "Open
 * entity" href that shipped pointing at `/app/releases/<id>`, which only ever
 * had a `tasks/` child.
 *
 * Prefetch (`?_rsc=`, `Next-Router-Prefetch`) counts on purpose: the dead link
 * was only ever requested as a prefetch, so skipping prefetches would hide
 * exactly the defect this check exists to catch.
 *
 * @param {{ status?: number, url?: string }} response
 * @param {{
 *   baseUrl?: string,
 *   route?: string,
 *   servesRoute?: (pathname: string) => boolean,
 *   expectsMiss?: (pathname: string) => boolean,
 * }} context
 */
export function firstPartyDeadRouteFailure(response, context) {
  const status = Number(response?.status);
  if (!Number.isFinite(status) || status < 400 || status >= 500) return null;
  if (typeof context?.servesRoute !== 'function') return null;
  const url = String(response?.url ?? '');
  if (!sameOrigin(url, context.baseUrl)) return null;
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  if (pathname === '/api' || pathname.startsWith('/api/')) return null;
  // A path that exists to render the not-found boundary must miss on purpose.
  if (
    typeof context.expectsMiss === 'function' &&
    context.expectsMiss(pathname)
  )
    return null;
  if (context.servesRoute(pathname)) return null;
  return {
    type: 'dead-internal-route',
    status,
    url,
    page: context.route ?? null,
  };
}

/** The line the lane prints when a first-party dead route answered. */
export function describeDeadInternalRoute(failure) {
  const page = failure?.page ? ` requested by ${failure.page}` : '';
  return `HTTP ${failure?.status} from ${failure?.url}${page}: no app route serves that path`;
}

/** One index per checkout: the app tree does not change mid-run. */
const indexCache = new Map();

/**
 * Watch a capture page for first-party dead routes and record each on
 * `runtimeFailures`. Owns the route index so the capture runner gains no
 * bookkeeping of its own.
 *
 * @param {{ on: (event: string, handler: (response: unknown) => void) => void }} page
 * @param {unknown[]} runtimeFailures
 * @param {{ baseUrl?: string, route?: string, repoRoot?: string, expectsMiss?: (pathname: string) => boolean }} context
 */
export function watchDeadInternalRoutes(page, runtimeFailures, context) {
  const repoRoot = context?.repoRoot ?? process.cwd();
  const servesRoute =
    indexCache.get(repoRoot) ??
    indexCache.set(repoRoot, buildAppRouteIndex(repoRoot)).get(repoRoot);
  page.on('response', response => {
    const failure = firstPartyDeadRouteFailure(response, {
      ...context,
      servesRoute,
    });
    if (failure) runtimeFailures.push(failure);
  });
}
