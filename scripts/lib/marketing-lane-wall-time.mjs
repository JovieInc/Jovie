#!/usr/bin/env node
/**
 * Marketing-lane wall time (JOV-17666, Tim 2026-12-19: marketing PRs must not
 * spend minutes on checks their files cannot affect; the lane's bar is three
 * minutes of wall time, PR run and merge group run each).
 *
 * One measurement per run, recorded where the run's aggregate gate passes:
 * Source Validation's PR Ready on the PR, and ci.yml's merge-group PR Ready on
 * the combined head. A run is in the lane when every changed file sits on a
 * marketing surface (scripts/lib/marketing-fast-track.mjs). The bar lives next
 * to the CI duration ratchet in .github/ci-harness/duration-ratchet.json.
 * Over the bar is a warning annotation plus a metric line, never a red gate:
 * runner speed must not decide whether a correct PR merges.
 *
 *   node scripts/lib/marketing-lane-wall-time.mjs classify --files <paths.txt>
 *     prints marketing_only=<bool> and bar_seconds=<n> (GITHUB_OUTPUT lines)
 *   node scripts/lib/marketing-lane-wall-time.mjs record --surface pr|merge_group \
 *     --started-at <iso> [--finished-at <iso>] (--files <paths.txt> | --marketing-only true|false)
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { classifyMarketingFiles } from './marketing-fast-track.mjs';

export const METRIC_SCHEMA = 'jovie-marketing-lane-wall-time/v1';
export const METRIC_PREFIX = 'marketing-lane-wall-time:';
export const SURFACES = Object.freeze(['pr', 'merge_group']);
export const RATCHET_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../.github/ci-harness/duration-ratchet.json'
);

/** @param {unknown} ratchet parsed duration-ratchet.json */
export function marketingLaneBarSeconds(ratchet) {
  const bar = /** @type {any} */ (ratchet)?.marketingLane?.barSeconds;
  if (!Number.isInteger(bar) || bar <= 0) {
    throw new Error(
      'duration-ratchet.json marketingLane.barSeconds must be a positive integer'
    );
  }
  return bar;
}

export function loadMarketingLaneBarSeconds(path = RATCHET_PATH) {
  return marketingLaneBarSeconds(JSON.parse(readFileSync(path, 'utf8')));
}

/** @param {string} text newline-separated repository paths */
export function parsePathList(text) {
  return String(text ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

/**
 * @param {{ surface: string, marketingOnly: boolean, startedAt: string, finishedAt: string, barSeconds: number }} input
 */
export function evaluateMarketingLaneWallTime({
  surface,
  marketingOnly,
  startedAt,
  finishedAt,
  barSeconds,
}) {
  if (!SURFACES.includes(surface)) {
    throw new Error(`Unknown marketing-lane surface: ${surface}`);
  }
  if (!marketingOnly) {
    return { schema: METRIC_SCHEMA, surface, applicable: false };
  }
  const start = Date.parse(startedAt);
  const end = Date.parse(finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    throw new Error(`Invalid run window: ${startedAt} .. ${finishedAt}`);
  }
  const wallSeconds = Math.round((end - start) / 1000);
  return {
    schema: METRIC_SCHEMA,
    surface,
    applicable: true,
    wallSeconds,
    barSeconds,
    withinBar: wallSeconds <= barSeconds,
  };
}

const SURFACE_LABEL = { pr: 'PR run', merge_group: 'merge group run' };

/** @param {ReturnType<typeof evaluateMarketingLaneWallTime>} result */
export function renderMarketingLaneReport(result) {
  const lines = [`${METRIC_PREFIX} ${JSON.stringify(result)}`];
  if (!result.applicable) {
    lines.push(
      'Not a marketing-only change; the marketing-lane bar does not apply.'
    );
    return { lines, summary: '' };
  }
  const label = SURFACE_LABEL[result.surface];
  const verdict = result.withinBar ? 'within' : 'over';
  if (!result.withinBar) {
    lines.push(
      `::warning title=Marketing lane over its ${result.barSeconds}s bar::This marketing-only ${label} reached PR Ready in ${result.wallSeconds}s (bar ${result.barSeconds}s, JOV-17666).`
    );
  }
  const summary = [
    '### Marketing-lane wall time',
    '',
    `Marketing-only ${label}: **${result.wallSeconds}s** to PR Ready, ${verdict} the ${result.barSeconds}s bar.`,
    '',
  ].join('\n');
  return { lines, summary };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i];
    if (!key?.startsWith('--') || rest[i + 1] === undefined) {
      throw new Error(`Malformed argument near ${key ?? '(end)'}`);
    }
    args[key.slice(2)] = rest[i + 1];
  }
  return { command, args };
}

function marketingOnlyFrom(args) {
  if (args.files !== undefined) {
    return classifyMarketingFiles(
      parsePathList(readFileSync(args.files, 'utf8'))
    ).marketingOnly;
  }
  if (args['marketing-only'] === 'true' || args['marketing-only'] === 'false') {
    return args['marketing-only'] === 'true';
  }
  throw new Error('Pass --files <paths.txt> or --marketing-only true|false');
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const { command, args } = parseArgs(argv);
  const barSeconds = loadMarketingLaneBarSeconds(args.ratchet);
  if (command === 'classify') {
    process.stdout.write(
      `marketing_only=${marketingOnlyFrom(args)}\nbar_seconds=${barSeconds}\n`
    );
    return;
  }
  if (command !== 'record') throw new Error(`Unknown command: ${command}`);
  const result = evaluateMarketingLaneWallTime({
    surface: args.surface,
    marketingOnly: marketingOnlyFrom(args),
    startedAt: args['started-at'],
    finishedAt: args['finished-at'] ?? new Date().toISOString(),
    barSeconds,
  });
  const { lines, summary } = renderMarketingLaneReport(result);
  process.stdout.write(`${lines.join('\n')}\n`);
  if (summary && env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
