// Product readiness gate (Tim, 2026-11-08: "first we need agent to crawl the
// whole product and declare it ready. if they find jank, we ship fix and
// repeat"). Pure: judges a crawl receipt; crawl.mjs produces it.
//
// "Ready" is not a judgment call. It needs a fresh crawl of the deployed
// build, as a stranger and signed in, that covered every page route the app
// ships with zero findings. A route seen only behind a sign-in wall is not
// covered; a route the crawl can't reach counts only as a reviewed exception
// (uncovered entry with accepted: true), never by the crawler's own say-so.
// A signed-in /app load that ended on another page is not covered either,
// unless the route is a reviewed alias that landed on its target
// (redirect-aliases.mjs).
import {
  aliasLandings,
  landingPath,
  loadCoverage,
} from './redirect-aliases.mjs';

export const THRESHOLDS = Object.freeze({
  cls: 0.1, // web.dev "good" CLS
  lcpMs: 2500, // web.dev "good" LCP
  longTaskMs: 200, // a main-thread stall the visitor sees as a frozen frame
  loadMs: 5000,
});

// Sentence-start capitals count; TODO and NaN stay exact so "Todo list" or
// "Nan" (a name) aren't flagged. [object Object] has no word edges.
export const PLACEHOLDER =
  /\b(?:[Ll]orem ipsum|TODO|FIXME|undefined|NaN|[Pp]laceholder text)\b|\[object Object\]/;

// Timing on a shared CI runner is noisy: across three crawls on Nov 8 only
// one of 13 frozen frames came back on the same page. A page that trips a
// timing threshold is loaded twice more and judged on the median of three.
// Layout shift, errors and broken routes are judged on the first load.
export const TIMING_SAMPLES = 3;

/** @param {{ error?: string, lcpMs?: number, longestTaskMs?: number }} page */
export function timingSuspect(page) {
  return (
    !page.error &&
    ((page.lcpMs ?? 0) > THRESHOLDS.lcpMs ||
      (page.longestTaskMs ?? 0) > THRESHOLDS.longTaskMs)
  );
}

/**
 * The element inserted last in the half second before a shift at `atMs`
 * (the tallest, among inserts in the same batch), which is usually what
 * pushed the moved element. An earlier, larger insert already settled
 * before the shift, so it is not the cause.
 * @param {{ node: string, atMs: number, h: number }[] | undefined} added
 * @param {number | undefined} atMs
 */
export function causeOf(added, atMs) {
  if (!Number.isFinite(atMs)) return undefined;
  let best;
  for (const a of added ?? []) {
    if (a.atMs > atMs || a.atMs < atMs - 500) continue;
    if (!best || a.atMs > best.atMs || (a.atMs === best.atMs && a.h > best.h))
      best = a;
  }
  return best;
}

/**
 * The three largest layout-shift sources of a MEASURE result, each with how
 * it moved and, when one landed just before, the insert that pushed it.
 * @param {any} m
 */
export function clsSourcesOf(m) {
  return Object.entries(m.shifts ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([node, value]) => ({
      node,
      value: Number(value.toFixed(4)),
    }))
    .map(s => {
      const { added, ...move } = m.moves?.[s.node] ?? {};
      const cause = causeOf(added, move.atMs);
      return cause
        ? {
            ...s,
            ...move,
            after: { node: cause.node, h: cause.h, atMs: cause.atMs },
          }
        : { ...s, ...move };
    });
}

/**
 * How far a layout-shift source moved down (negative: up), in whole pixels,
 * or undefined when its top edge stayed put (a sideways move or a resize in
 * place), so the crawler keeps looking for the move that pushed it. Runs in
 * the page too, so it uses nothing outside its arguments.
 * @param {{ y: number } | undefined} a
 * @param {{ y: number } | undefined} b
 */
export function verticalMove(a, b) {
  if (!a || !b) return undefined;
  const dy = Math.round(b.y - a.y);
  return dy === 0 ? undefined : dy;
}

/** Median of the samples; the lower middle for an even count. */
export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Frames whose own console output is not the product's: Cloudflare's
// challenge iframe logs CSP probes and devtools noise to itself.
export const THIRD_PARTY_FRAME_HOSTS = Object.freeze([
  'challenges.cloudflare.com',
]);

/** @param {string | undefined} url */
export function fromThirdPartyFrame(url) {
  if (!url) return false;
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return THIRD_PARTY_FRAME_HOSTS.some(
    h => host === h || host.endsWith(`.${h}`)
  );
}

/**
 * True when a reviewed list says the route is meant to 404 in production.
 * @param {string} route
 * @param {{ prefix: string, reason: string, exact?: boolean }[]} closed
 */
export function isClosedInProduction(route, closed) {
  return closed.some(
    c =>
      c.reason &&
      (route === c.prefix || (!c.exact && route.startsWith(`${c.prefix}/`)))
  );
}

// What the claim banner says on an unclaimed profile.
export const CLAIM_BANNER = /profile is unclaimed|claim (this|your) profile/i;

export const IDENTITIES = Object.freeze(['stranger', 'signed-in']);

const movedHow = s =>
  Number.isFinite(s.dy) && Number.isFinite(s.atMs)
    ? `, ${Math.abs(s.dy)}px ${s.dy < 0 ? 'up' : 'down'} at ${s.atMs}ms${
        s.after
          ? ` after ${s.after.node} (${s.after.h}px) appeared at ${s.after.atMs}ms`
          : ''
      }`
    : '';

const shiftedBy = page =>
  page.clsSources?.length
    ? `; moved: ${page.clsSources.map(s => `${s.node} (${s.value.toFixed(3)}${movedHow(s)})`).join(', ')}`
    : '';

/** What ran in the page's longest animation frame, slowest script first. */
const blockedBy = page => {
  const fr = page.frame;
  if (!fr?.scripts?.length) return '';
  const scripts = fr.scripts
    .map(
      x =>
        `${x.fn ? `${x.fn} in ` : ''}${x.src || 'inline'} via ${x.invoker} ${x.ms}ms`
    )
    .join(', ');
  return `; longest frame ${fr.ms}ms at ${fr.atMs}ms (layout ${fr.layoutMs}ms): ${scripts}`;
};

const ofSamples = page =>
  page.timingSamples > 1 ? ` (median of ${page.timingSamples} loads)` : '';

/**
 * @param {{ route: string, identity: string, viewport: string, status?: number,
 *   error?: string, authGated?: boolean, cls?: number, lcpMs?: number,
 *   longestTaskMs?: number, loadMs?: number, consoleErrors?: string[],
 *   failedRequests?: string[], placeholder?: string|null,
 *   horizontalOverflow?: boolean, url?: string, expectClaimBanner?: boolean,
 *   claimBanner?: boolean, timingSamples?: number,
 *   frame?: { ms: number, atMs: number, layoutMs: number,
 *     scripts: { src: string, fn: string, invoker: string, ms: number }[] },
 *   clsSources?: { node: string, value: number, dy?: number, atMs?: number,
 *     after?: { node: string, h: number, atMs: number } }[] }} page
 * @returns {{ route: string, identity: string, viewport: string, kind: string, detail: string }[]}
 */
export function pageFindings(page, closed = []) {
  const at = {
    route: page.route,
    identity: page.identity,
    viewport: page.viewport,
  };
  const f = (kind, detail) => ({ ...at, kind, detail });
  if (page.error) return [f('unreachable', page.error)];
  if (isClosedInProduction(page.route, closed))
    return page.status === 404
      ? []
      : [
          f(
            'closed-route-open',
            `HTTP ${page.status}; listed as closed in production`
          ),
        ];
  // Signed in, a sign-in wall means the session was lost: that is jank.
  if (page.authGated)
    return page.identity === 'signed-in'
      ? [f('session-lost', 'sent to sign in while signed in')]
      : [];
  const out = [];
  const landed = loadCoverage(page);
  if (landed.kind === 'redirected') {
    const to = [...aliasLandings(page.route)];
    out.push(
      f(
        'unexpected-redirect',
        `landed on ${landed.landed}, not ${landingPath(page.url ?? page.route)}${
          to.length ? ` (reviewed alias of ${to.join(' or ')})` : ''
        }`
      )
    );
  }
  if (page.status >= 500) out.push(f('server-error', `HTTP ${page.status}`));
  else if (page.status >= 400)
    out.push(f('broken-route', `HTTP ${page.status}`));
  if (page.expectClaimBanner && page.claimBanner === false)
    out.push(
      f('claim-banner-missing', `no claim banner on ${page.url ?? page.route}`)
    );
  if ((page.cls ?? 0) > THRESHOLDS.cls)
    out.push(
      f(
        'layout-shift',
        `CLS ${page.cls.toFixed(3)} > ${THRESHOLDS.cls}${shiftedBy(page)}`
      )
    );
  if ((page.lcpMs ?? 0) > THRESHOLDS.lcpMs)
    out.push(
      f(
        'slow-paint',
        `LCP ${Math.round(page.lcpMs)}ms > ${THRESHOLDS.lcpMs}ms${ofSamples(page)}`
      )
    );
  if ((page.longestTaskMs ?? 0) > THRESHOLDS.longTaskMs)
    out.push(
      f(
        'frozen-frame',
        `main thread blocked ${Math.round(page.longestTaskMs)}ms${ofSamples(page)}${blockedBy(page)}`
      )
    );
  if ((page.loadMs ?? 0) > THRESHOLDS.loadMs)
    out.push(
      f(
        'slow-load',
        `load ${Math.round(page.loadMs)}ms > ${THRESHOLDS.loadMs}ms`
      )
    );
  for (const e of page.consoleErrors ?? []) out.push(f('console-error', e));
  for (const r of page.failedRequests ?? []) out.push(f('failed-request', r));
  if (page.placeholder)
    out.push(f('placeholder', `page shows "${page.placeholder}"`));
  if (page.horizontalOverflow) out.push(f('overflow', 'page scrolls sideways'));
  return out;
}

/**
 * One finding per overlay left on screen without its anchor during an
 * interaction walk (overlay-walk.mjs), with the steps that led to it.
 * @param {{ route: string, identity: string, viewport?: string,
 *   steps?: { step: string, trail?: string[], screenshot?: string | null,
 *     orphans?: { kind: string, text: string, overlay: string, reason: string,
 *       anchor: string | null }[] }[] }} walk
 */
export function overlayWalkFindings(walk) {
  return (walk.steps ?? []).flatMap(s =>
    (s.orphans ?? []).map(o => ({
      route: walk.route,
      identity: walk.identity,
      viewport: walk.viewport ?? 'desktop',
      kind: 'orphaned-overlay',
      detail: `${o.kind} ${o.text ? `"${o.text}"` : o.overlay} left on screen (${o.reason}${
        o.anchor ? `: ${o.anchor}` : ''
      }) after: ${(s.trail ?? [s.step]).join(' > ')}${
        s.screenshot ? `; screenshot ${s.screenshot}` : ''
      }`,
    }))
  );
}

/**
 * @param {{ origin: string, sha?: string, at: string, routes: string[],
 *   uncovered?: { route: string, reason: string, accepted?: boolean }[],
 *   closedInProduction?: { prefix: string, reason: string, exact?: boolean }[],
 *   outOfTime?: { loadsLeft: number, resamplesLeft: number } | null,
 *   strangerOnlyShards?: number[],
 *   traffic?: { admission?: { blocked?: number, visitsNotStarted?: number }, accounting?: unknown },
 *   overlayWalks?: { walks: (Parameters<typeof overlayWalkFindings>[0] & { stoppedForTime?: boolean, cleanupPending?: boolean, error?: string })[], left?: number, skipped?: unknown[] },
 *   pages: Parameters<typeof pageFindings>[0][] }} receipt
 * @param {{ now?: number, deployedSha?: string }} [opts]
 */
export function productReady(receipt, opts = {}) {
  const now = opts.now ?? Date.now();
  const reasons = [];
  const closed = receipt?.closedInProduction ?? [];
  const findings = [
    ...(receipt?.pages ?? []).flatMap(p => pageFindings(p, closed)),
    ...(receipt?.overlayWalks?.walks ?? []).flatMap(overlayWalkFindings),
  ];
  if (!receipt?.pages?.length) reasons.push('no crawl');
  else {
    const age = now - Date.parse(receipt.at);
    if (!(age <= MAX_AGE_MS)) reasons.push('crawl is older than a day');
    if (opts.deployedSha && receipt.sha !== opts.deployedSha)
      reasons.push('crawl is not of the deployed build');
    for (const id of IDENTITIES)
      if (!receipt.pages.some(p => p.identity === id && !p.error))
        reasons.push(
          `not crawled ${id === 'stranger' ? 'as a stranger' : 'signed in'}`
        );
    const strangerOnly = receipt.strangerOnlyShards ?? [];
    if (strangerOnly.length)
      reasons.push(
        `shard ${strangerOnly.join(', ')} crawled only as a stranger`
      );
    const { notCovered } = routeCoverage(receipt);
    if (notCovered.length) {
      const admin = notCovered.filter(n => n.kind === 'needs-admin').length;
      reasons.push(
        `${notCovered.length} page routes not crawled${
          admin ? ` (${admin} need an admin identity)` : ''
        }`
      );
    }
    const late = receipt.outOfTime;
    if (late?.loadsLeft)
      reasons.push(
        `crawl hit its deadline with ${late.loadsLeft} page loads not made`
      );
    if (late?.resamplesLeft)
      reasons.push(
        `crawl hit its deadline with ${late.resamplesLeft} timing suspects judged on one load`
      );
  }
  const overlays = receipt?.overlayWalks;
  const admission = receipt?.traffic?.admission;
  if (admission?.blocked || admission?.visitsNotStarted)
    reasons.push(
      `crawl admission budget stopped ${admission.blocked || 0} request hops and ${admission.visitsNotStarted || 0} visits`
    );
  if (overlays?.left || overlays?.skipped?.length)
    reasons.push(
      `${overlays.left || overlays.skipped.length} overlay pages not walked before the deadline`
    );
  if (overlays?.walks?.some(w => w.stoppedForTime))
    reasons.push('overlay walks stopped at the deadline');
  if (overlays?.walks?.some(w => w.error))
    reasons.push('overlay walks stopped on an error');
  if (overlays?.walks?.some(w => w.cleanupPending))
    reasons.push('overlay walk cleanup is unconfirmed');
  if (findings.length) reasons.push(`${findings.length} findings`);
  return { ready: reasons.length === 0, reasons, findings };
}

// Best evidence first: a route counts as what its best load proved.
const PROOF = [
  'covered',
  'alias',
  'needs-admin',
  'redirected',
  'unknown',
  'sign-in-wall',
  'error',
];
const NOT_COVERED = {
  'needs-admin': ({ landed, status }) =>
    [401, 403].includes(status)
      ? `not covered (needs admin identity): the test identity got HTTP ${status}`
      : `not covered (needs admin identity): the test identity was sent to ${landed}`,
  redirected: ({ landed }) => `not covered: landed on ${landed}`,
  unknown: () => 'not covered: no final URL was recorded',
  'sign-in-wall': () => 'not covered: every load stopped at the sign-in wall',
  error: () => 'not covered: every load failed',
};

/**
 * What the crawl proved about each page route: rendered it (covered), saw a
 * reviewed alias land on its target (redirectedAsExpected), a reviewed
 * exception (accepted), or nothing, with the reason (notCovered; kind is
 * needs-admin, no-sample, redirected or other).
 * @param {{ routes?: string[], pages?: any[],
 *   uncovered?: { route: string, reason: string, accepted?: boolean, kind?: string }[] }} receipt
 */
export function routeCoverage(receipt) {
  const best = new Map();
  for (const p of receipt?.pages ?? []) {
    const c = p.error
      ? { kind: 'error' }
      : p.authGated
        ? { kind: 'sign-in-wall' }
        : loadCoverage(p);
    const prior = best.get(p.route);
    if (!prior || PROOF.indexOf(c.kind) < PROOF.indexOf(prior.kind))
      best.set(p.route, { ...c, status: p.status });
  }
  const accepted = new Set(
    (receipt?.uncovered ?? [])
      .filter(u => u.accepted === true && u.reason)
      .map(u => u.route)
  );
  const gaps = new Map(
    (receipt?.uncovered ?? [])
      .filter(u => u.accepted !== true)
      .map(u => [u.route, u])
  );
  const out = {
    covered: [],
    redirectedAsExpected: [],
    accepted: [],
    notCovered: [],
  };
  for (const route of [...new Set(receipt?.routes ?? [])].sort()) {
    const b = best.get(route);
    if (b?.kind === 'covered') out.covered.push(route);
    else if (b?.kind === 'alias') out.redirectedAsExpected.push(route);
    else if (accepted.has(route)) out.accepted.push(route);
    else if (b && b.kind !== 'error' && b.kind !== 'sign-in-wall')
      out.notCovered.push({
        route,
        kind: b.kind === 'unknown' ? 'other' : b.kind,
        reason: NOT_COVERED[b.kind](b),
      });
    else if (gaps.has(route)) {
      const g = gaps.get(route);
      out.notCovered.push({
        route,
        kind: g.kind ?? 'other',
        reason: g.reason,
      });
    } else
      out.notCovered.push({
        route,
        kind: 'other',
        reason: b ? NOT_COVERED[b.kind](b) : 'not covered: not loaded',
      });
  }
  return out;
}

/** Most visitor-visible first: broken before slow before cosmetic. */
const ORDER = [
  'unreachable',
  'server-error',
  'broken-route',
  'session-lost',
  'unexpected-redirect',
  'claim-banner-missing',
  'closed-route-open',
  'frozen-frame',
  'orphaned-overlay',
  'layout-shift',
  'slow-paint',
  'slow-load',
  'console-error',
  'failed-request',
  'placeholder',
  'overflow',
];
export function rankFindings(findings) {
  return [...findings].sort(
    (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)
  );
}
