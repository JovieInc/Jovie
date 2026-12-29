/**
 * "Looks right" verdict per screen (JOV-17939). Every screen carries two
 * verdicts: works (certification, deploy-gating) and looks right (this file,
 * never deploy-gating). Looks right is one of:
 *
 *   matches   - the route has an approved, enforced Pen binding, and no live
 *               comparison against that approved design failed
 *   differs   - an approved design exists, but production differs from it or
 *               nothing holds the route to it (enforce is false)
 *   no-design - no approved design (unbound, or not in pen-bindings.json)
 *
 * Only "matches" is a pass. Inputs are pen-bindings.json and, on the live
 * build, the pen-golden-path receipt; there is no comparer here. The ratchet
 * baseline (looks-right.baseline.json) lists the routes that do not pass
 * today; it may only shrink.
 */
import {
  isEnforced,
  matchesAny,
  routeState,
  routesForFiles,
} from './pen-bindings-lib.mjs';

export const LOOKS_RIGHT_BASELINE_PATH =
  'docs/design-system/looks-right.baseline.json';
export const LOOKS_RIGHT_BASELINE_SCHEMA = 'jovie.looks-right-baseline/v1';
export const VERDICTS = Object.freeze(['matches', 'differs', 'no-design']);
/** Route folders whose new page files must arrive with a binding. */
export const SCREEN_PAGE_GLOBS = Object.freeze([
  'apps/web/app/(marketing)/**/page.tsx',
  'apps/web/app/(home)/**/page.tsx',
]);
const IGNORE_SOURCE_GLOBS = [
  '**/*.test.*',
  '**/*.stories.*',
  '**/__tests__/**',
];

export const isPass = verdict => verdict?.verdict === 'matches';

function approvedNodeIds(entry) {
  return new Set(
    Object.values(entry?.viewports ?? {})
      .flat()
      .map(frame => frame?.nodeId)
      .filter(Boolean)
  );
}

/** Strip a query and trailing slash: "/testartist?claim=1" -> "/testartist". */
function pathOf(route) {
  const path = String(route ?? '').split(/[?#]/)[0] || '/';
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/**
 * The pen-bindings route a concrete path belongs to: an exact entry first,
 * else the pattern with the fewest dynamic segments ("/tim" -> "/[username]").
 */
export function bindingRouteFor(route, bindings) {
  const path = pathOf(route);
  const routes = Object.keys(bindings?.routes ?? {});
  if (routes.includes(path)) return path;
  const parts = path.split('/').filter(Boolean);
  const candidates = routes
    .map(pattern => {
      const segs = pattern.split('/').filter(Boolean);
      if (segs.length !== parts.length) return null;
      let dynamic = 0;
      for (let i = 0; i < segs.length; i++) {
        if (/^\[[^\]]+\]$/.test(segs[i])) dynamic++;
        else if (segs[i] !== parts[i]) return null;
      }
      return { pattern, dynamic };
    })
    .filter(Boolean)
    .sort(
      (a, b) => a.dynamic - b.dynamic || a.pattern.localeCompare(b.pattern)
    );
  return candidates[0]?.pattern ?? null;
}

/**
 * Live receipt rows (pen-still-diff, via pen-golden-path) that compared this
 * route against its approved design. A row against any other Pen node (a
 * reference frame) says nothing about the approved design and is ignored.
 */
function approvedRows(route, entry, receipt, bindings) {
  const nodes = approvedNodeIds(entry);
  return (receipt?.frames ?? []).filter(
    row =>
      row?.route != null &&
      bindingRouteFor(row.route, bindings) === route &&
      nodes.has(row.penNodeId)
  );
}

/**
 * @param {string} route
 * @param {any} bindings
 * @param {{ receipt?: any }} [options]
 * @returns {{ route: string, verdict: 'matches' | 'differs' | 'no-design', reason: string }}
 */
export function routeVerdict(route, bindings, { receipt = null } = {}) {
  const entry = bindings?.routes?.[route];
  if (!entry)
    return {
      route,
      verdict: 'no-design',
      reason: 'not in pen-bindings.json',
    };
  if (routeState(entry) !== 'bound')
    return { route, verdict: 'no-design', reason: 'no approved design' };
  const rows = approvedRows(route, entry, receipt, bindings);
  const failed = rows.filter(row => row.verdict === 'fail');
  if (failed.length)
    return {
      route,
      verdict: 'differs',
      reason: `production differs from the approved design: ${failed
        .map(
          row =>
            `${row.sectionId}@${row.viewport}${row.reason ? ` (${row.reason})` : ''}`
        )
        .join(', ')}`,
    };
  if (!isEnforced(entry))
    return {
      route,
      verdict: 'differs',
      reason:
        'approved design is not enforced; Pen Diff does not hold the route to it',
    };
  const passed = rows.filter(row => row.verdict === 'pass').length;
  return {
    route,
    verdict: 'matches',
    reason: passed
      ? `matches the approved design (${passed} live section${passed === 1 ? '' : 's'} compared)`
      : 'matches the approved design (enforced by Pen Diff)',
  };
}

/** Verdicts for every route in the manifest, in manifest order. */
export function looksRightVerdicts(bindings, options = {}) {
  return Object.keys(bindings?.routes ?? {}).map(route =>
    routeVerdict(route, bindings, options)
  );
}

/** Baseline object from current verdicts: every route that does not pass. */
export function baselineFromVerdicts(verdicts) {
  const routes = {};
  for (const v of verdicts) if (!isPass(v)) routes[v.route] = v.verdict;
  return { schema: LOOKS_RIGHT_BASELINE_SCHEMA, routes };
}

export function validateBaseline(baseline) {
  if (!baseline || typeof baseline !== 'object')
    return ['baseline must be an object'];
  const errors = [];
  if (baseline.schema !== LOOKS_RIGHT_BASELINE_SCHEMA)
    errors.push(`baseline schema must be ${LOOKS_RIGHT_BASELINE_SCHEMA}`);
  if (
    !baseline.routes ||
    typeof baseline.routes !== 'object' ||
    Array.isArray(baseline.routes)
  )
    return [...errors, 'baseline routes must be an object'];
  for (const [route, verdict] of Object.entries(baseline.routes))
    if (!VERDICTS.includes(verdict) || verdict === 'matches')
      errors.push(`baseline "${route}": verdict must be differs or no-design`);
  return errors;
}

/**
 * The ratchet. Existing non-passing screens never fail; the check fails only
 * when a screen arrives without a design, a screen that passed stops
 * passing, or the baseline grows or goes stale.
 *
 * @param {{
 *   bindings: any,
 *   baseline: any,
 *   baseBaseline?: any,
 *   baseBindings?: any,
 *   addedFiles?: readonly string[],
 *   trackedFiles?: readonly string[] | null,
 * }} input
 * @returns {{ errors: string[], verdicts: ReturnType<typeof routeVerdict>[] }}
 */
export function checkLooksRight({
  bindings,
  baseline,
  baseBaseline = null,
  baseBindings = null,
  addedFiles = [],
  trackedFiles = null,
}) {
  const errors = validateBaseline(baseline);
  const verdicts = looksRightVerdicts(bindings);
  if (errors.length) return { errors, verdicts };
  const listed = baseline.routes;
  for (const v of verdicts) {
    if (isPass(v)) {
      if (v.route in listed)
        errors.push(
          `${v.route} now looks right; remove it from ${LOOKS_RIGHT_BASELINE_PATH} (pnpm design:looks-right shrink)`
        );
      continue;
    }
    if (!(v.route in listed)) {
      const passedBefore = baseBindings
        ? isPass(routeVerdict(v.route, baseBindings))
        : false;
      errors.push(
        passedBefore
          ? `${v.route} looked right on the base branch and now does not (${v.verdict}: ${v.reason})`
          : `${v.route} has no passing looks-right verdict (${v.verdict}: ${v.reason}); a new screen needs an approved, enforced Pen binding`
      );
    } else if (listed[v.route] !== v.verdict)
      errors.push(
        `${v.route} is ${v.verdict} but the baseline says ${listed[v.route]}; run pnpm design:looks-right shrink`
      );
  }
  for (const route of Object.keys(listed))
    if (!bindings?.routes?.[route])
      errors.push(
        `baseline lists ${route}, which is not in pen-bindings.json; remove it (pnpm design:looks-right shrink)`
      );
  if (baseBaseline?.routes)
    for (const route of Object.keys(listed))
      if (!(route in baseBaseline.routes))
        errors.push(
          `baseline gained ${route}; ${LOOKS_RIGHT_BASELINE_PATH} can only shrink`
        );
  if (baseBindings?.routes)
    for (const route of Object.keys(baseBindings.routes)) {
      if (bindings?.routes?.[route]) continue;
      if (!isPass(routeVerdict(route, baseBindings))) continue;
      const sources = baseBindings.routes[route].sources ?? [];
      const stillServed =
        trackedFiles === null ||
        trackedFiles.some(file => matchesAny(file, sources));
      if (stillServed)
        errors.push(
          `${route} looked right on the base branch and its binding was removed while its sources remain`
        );
    }
  const live = addedFiles.filter(f => !matchesAny(f, IGNORE_SOURCE_GLOBS));
  for (const file of live.filter(f => matchesAny(f, SCREEN_PAGE_GLOBS)))
    if (routesForFiles(bindings, [file]).length === 0)
      errors.push(
        `new screen ${file} is not covered by any pen-bindings.json route; bind it to an approved design`
      );
  return { errors, verdicts };
}

/**
 * Golden Path screens for the certification summary: one row per frame in
 * the Golden Path Pen manifest, with its works status (the surface's prod
 * cert receipt) and its looks-right verdict.
 *
 * @param {{ manifest: any, bindings: any, penReceipt?: any, certReceipts?: readonly any[] }} input
 */
export function goldenPathScreens({
  manifest,
  bindings,
  penReceipt = null,
  certReceipts = [],
}) {
  const bySurface = new Map(certReceipts.map(r => [r.surface, r]));
  return (manifest?.frames ?? [])
    .filter(frame => frame?.sectionId && frame?.route)
    .map(frame => {
      const surface = String(frame.sectionId).split('/')[0];
      const route = bindingRouteFor(frame.route, bindings);
      const looksRight = route
        ? routeVerdict(route, bindings, { receipt: penReceipt })
        : {
            route: pathOf(frame.route),
            verdict: 'no-design',
            reason: 'not in pen-bindings.json',
          };
      return {
        screen: frame.sectionId,
        surface,
        path: frame.route,
        bindingRoute: route,
        works: bySurface.get(surface)?.status ?? 'missing',
        looksRight: looksRight.verdict,
        reason: looksRight.reason,
      };
    });
}

export function formatScreensMarkdown(screens) {
  const pass = screens.filter(s => s.looksRight === 'matches').length;
  return [
    `### Golden Path screens: works and looks right (${pass} of ${screens.length} look right)`,
    '',
    '| Screen | Route | Works | Looks right | Why |',
    '|---|---|---|---|---|',
    ...screens.map(
      s =>
        `| ${s.screen} | \`${s.path}\` | ${s.works} | ${s.looksRight} | ${s.reason} |`
    ),
    '',
    'Only "matches" is a pass. A screen is not verified, certified or done on works alone (JOV-17939).',
    '',
  ].join('\n');
}

const HOMEPAGE = /\bhome\s?page\b/i;
const ROUTE_TOKEN = /(?:^|[\s(`'"])(\/[A-Za-z0-9_\-[\]/]*)/g;
const DECLARED = /validation-required:\s*([a-z-]+(?:\s*,\s*[a-z-]+)*)/gi;

/**
 * Routes an issue is about: pen-bindings routes named exactly in its title, the
 * homepage when the title says so, and every route its merged files touch
 * when the description declares `validation-required: looks-right`.
 */
export function screenRoutesForIssue(
  { title = '', description = '', files = [] },
  bindings
) {
  const routes = new Set();
  if (!bindings?.routes) return [];
  for (const match of String(title).matchAll(ROUTE_TOKEN)) {
    const token = match[1].replace(/[.,;:!?]+$/, '');
    if (token === '/') continue;
    if (bindings.routes[token]) routes.add(token);
  }
  if (HOMEPAGE.test(String(title)) && bindings.routes['/']) routes.add('/');
  const declared = [...String(description).matchAll(DECLARED)].flatMap(m =>
    m[1].split(',').map(s => s.trim().toLowerCase())
  );
  if (declared.includes('looks-right')) {
    const live = (files ?? []).filter(f => !matchesAny(f, IGNORE_SOURCE_GLOBS));
    for (const r of routesForFiles(bindings, live)) routes.add(r.route);
  }
  return [...routes].sort();
}

/**
 * Completion holds for the Linear issue closer: a screen issue cannot reach
 * Done while its screen does not look right.
 */
export function looksRightHolds(issue, bindings, options = {}) {
  return screenRoutesForIssue(issue, bindings)
    .map(route => routeVerdict(route, bindings, options))
    .filter(v => !isPass(v))
    .map(
      v =>
        `Looks right is ${v.verdict} for ${v.route} (${v.reason}); a screen issue reaches Done only when the screen matches its approved design (JOV-17939).`
    );
}
