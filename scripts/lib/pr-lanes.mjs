/**
 * PR lanes from changed paths (JOV-17672, Tim 2026-12-19: "should that then stop
 * the marketing PRs from landing because there's 25 open macOS PRs?").
 *
 * One path map, one classifier. Every admission caller (pr:open, the green-source
 * undraft controller, the Open PR Cap backstop, Merge Queue Green Enroll and the
 * lane readout and replay) reads a PR's lane from here, so a churning lane is
 * budgeted and held on its own and never holds another.
 *
 * Longest prefix wins. Docs and root text files are neutral: they ride with
 * whatever else the PR changes. A PR whose files span two lanes is `shared`,
 * except marketing plus web (web) and CI plus fleet (CI). Unknown paths and
 * PRs with more files than one GraphQL page fail closed onto `shared`.
 */
import { MARKETING_PATH_PREFIXES } from './marketing-fast-track.mjs';

export const LANES = Object.freeze({
  MARKETING: 'marketing',
  WEB: 'web',
  IOS: 'ios',
  MACOS: 'macos',
  CI: 'ci',
  FLEET: 'fleet',
  SHARED: 'shared',
});

/** @type {readonly string[]} */
export const LANE_NAMES = Object.freeze(Object.values(LANES));

const NEUTRAL = 'neutral';

/** Above this many changed files the file list is one GraphQL page short. */
export const MAX_CLASSIFIED_FILES = 100;

/** @type {ReadonlyArray<readonly [string, string]>} */
export const LANE_PATH_PREFIXES = Object.freeze([
  ...MARKETING_PATH_PREFIXES.map(
    prefix => /** @type {const} */ ([prefix, LANES.MARKETING])
  ),
  ['apps/web/', LANES.WEB],
  ['apps/docs/', LANES.WEB],
  ['apps/console/', LANES.WEB],
  ['apps/extension/', LANES.WEB],
  ['apps/should-i-make/', LANES.WEB],
  ['apps/eve-pilot/', LANES.WEB],
  ['apps/ios/', LANES.IOS],
  ['fastlane/', LANES.IOS],
  ['Gemfile', LANES.IOS],
  ['apps/macos/', LANES.MACOS],
  ['apps/macos-swift/', LANES.MACOS],
  ['apps/desktop/', LANES.MACOS],
  ['apps/ovie/', LANES.MACOS],
  ['packages/apple/', LANES.MACOS],
  ['.github/', LANES.CI],
  ['infra/', LANES.CI],
  ['ops/', LANES.CI],
  ['workers/', LANES.CI],
  ['scripts/', LANES.FLEET],
  ['canon/', LANES.FLEET],
  ['.claude/', LANES.FLEET],
  ['.agents/', LANES.FLEET],
  ['.cursor/', LANES.FLEET],
  ['skills/', LANES.FLEET],
  ['skills-lock.json', LANES.FLEET],
  ['agentos/', LANES.FLEET],
  ['prompts/', LANES.FLEET],
  ['tools/', LANES.FLEET],
  ['docs/', NEUTRAL],
]);

const ROOT_TEXT = /^[^/]+\.(md|mdx|txt)$/i;

/** Lane of one path, `neutral` for docs, `shared` for anything unmapped. */
export function laneOfPath(path) {
  const text = String(path ?? '');
  if (!text || text.includes('..')) return LANES.SHARED;
  let best = null;
  for (const [prefix, lane] of LANE_PATH_PREFIXES)
    if (text.startsWith(prefix) && (!best || prefix.length > best[0].length))
      best = [prefix, lane];
  if (best) return best[1];
  return ROOT_TEXT.test(text) ? NEUTRAL : LANES.SHARED;
}

/** @type {ReadonlyArray<readonly [readonly string[], string]>} */
const PAIRS = Object.freeze([
  [[LANES.MARKETING, LANES.WEB], LANES.WEB],
  [[LANES.CI, LANES.FLEET], LANES.CI],
]);

function pathsOf(files) {
  return (files ?? []).flatMap(file =>
    typeof file === 'string'
      ? [file]
      : [file?.filename ?? file?.path, file?.previous_filename].filter(Boolean)
  );
}

/**
 * @param {Array<string | { filename?: string; path?: string; previous_filename?: string }>} files
 * @param {{ changedFiles?: number }} [options]
 * @returns {{ lane: string; reason: string; touched: string[] }}
 */
export function classifyPrLane(files, { changedFiles } = {}) {
  const paths = pathsOf(files);
  if (
    (Number.isFinite(changedFiles) && changedFiles > MAX_CLASSIFIED_FILES) ||
    paths.length > MAX_CLASSIFIED_FILES * 2
  )
    return { lane: LANES.SHARED, reason: 'too-many-files', touched: [] };
  if (paths.length === 0)
    return { lane: LANES.SHARED, reason: 'no-files', touched: [] };
  const touched = [...new Set(paths.map(laneOfPath))]
    .filter(lane => lane !== NEUTRAL)
    .sort();
  if (touched.length === 0)
    return { lane: LANES.FLEET, reason: 'docs-only', touched };
  if (touched.length === 1)
    return { lane: touched[0], reason: 'single-lane', touched };
  for (const [pair, lane] of PAIRS)
    if (touched.length === 2 && pair.every(name => touched.includes(name)))
      return { lane, reason: 'paired-lanes', touched };
  return { lane: LANES.SHARED, reason: 'spans-lanes', touched };
}

export function lanePriority(pr) {
  const labels = (pr.labels?.nodes ?? pr.labels ?? []).map(l => l.name ?? l);
  const priority = [
    'prod-blocking',
    'golden-path',
    'production-promotion',
    'security-fast-track',
    'compounding',
    'merge-queue',
    'lane-admission',
  ].find(label => labels.includes(label));
  if (priority) return priority;
  const subject = `${pr.title ?? ''}\n${pr.headRefName ?? pr.branch ?? ''}`;
  if (
    /\b(?:golden[- ]path|production[- ]promotion)\b/i.test(subject) ||
    /^fix(?:\([^)]+\))?:.*\b(?:merge[- ]queue|lane[- ]admission|open[- ]pr[- ]cap)\b/i.test(
      pr.title ?? ''
    )
  )
    return 'shipping-control';
  return null;
}
