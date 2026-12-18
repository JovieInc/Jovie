#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/shell-geometry.baseline.json","semantic":"combine-safe"}
/**
 * JOV-16595: the rendered shell geometry report the PR visual capture writes
 * (pr-visual-artifacts/shell-geometry.json) is enforced against the
 * shrink-only baseline in scripts/invariants/shell-geometry.baseline.json.
 *
 * The capture (pr-visual-review-capture.mjs) runs this gate right after
 * writing the report: new drift fails the capture step, and the JOV-5459
 * fail-closed evidence gate turns that into a red PR Visual Review lane.
 *
 * Fixes shrink the real counts and lower the baseline with
 * `node .github/scripts/pr-visual-shell-geometry-gate.mjs --update`
 * (shrink-only: raising a floor needs `--allow-raise '<justification>'`).
 * Metrics whose floor is `null` are advisory — reported, never blocking —
 * until the app shell fleet slices arm them with a numeric floor.
 *
 * Usage: node .github/scripts/pr-visual-shell-geometry-gate.mjs
 *        [--report <shell-geometry.json>] [--update] [--allow-raise <reason>]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCHEMA = 'jovie.shell-geometry/v1';
export const BASELINE_PATH = 'scripts/invariants/shell-geometry.baseline.json';

/** Tally drift entries per metric, plus one count per viewport whose
 * populated-screen coverage is insufficient (parity would be vacuous). */
export function findingCounts(report) {
  const counts = {};
  for (const entry of Array.isArray(report?.drift) ? report.drift : []) {
    if (typeof entry?.metric !== 'string') continue;
    counts[entry.metric] = (counts[entry.metric] ?? 0) + 1;
  }
  for (const [viewport, info] of Object.entries(report?.coverage ?? {})) {
    if (info?.status === 'insufficient')
      counts[`coverage.${viewport}`] =
        (counts[`coverage.${viewport}`] ?? 0) + 1;
  }
  return counts;
}

/**
 * Pure ratchet evaluation. A numeric floor blocks when the measured count is
 * higher; a `null` floor (or a metric absent from the baseline) reports
 * advisory notices instead. Malformed or stale reports fail closed.
 *
 * @param {{
 *   report?: {
 *     drift?: unknown[],
 *     coverage?: Record<string, unknown>,
 *     schema?: string,
 *     enforcement?: string,
 *     appScope?: { requested?: number, captured?: number },
 *   } | null,
 *   baseline?: { floors?: Record<string, number | null> },
 * }} params
 */
export function evaluateShellGeometry({ report, baseline }) {
  const failures = [];
  const notices = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return {
      ok: false,
      counts: {},
      failures: ['shell-geometry.json is missing or not an object'],
      notices,
    };
  }
  if (report.schema !== SCHEMA)
    failures.push(`unexpected report schema ${JSON.stringify(report.schema)}`);
  if (report.enforcement !== 'ratchet')
    failures.push(
      `report enforcement is ${JSON.stringify(report.enforcement)}, expected 'ratchet' — the capture predates the JOV-16595 ratchet`
    );
  if (!Array.isArray(report.drift)) failures.push('report has no drift array');
  // App routes were in scope but no app screen was captured: that capture
  // must never read as a clean parity report (fail closed, no floor).
  if (
    Number.isFinite(report.appScope?.requested) &&
    report.appScope.requested > 0 &&
    (report.appScope.captured ?? 0) === 0
  )
    failures.push(
      `${report.appScope.requested} app route(s) requested but no app screen was captured`
    );

  const counts = findingCounts(report);
  const floors = baseline?.floors ?? {};
  for (const [metric, count] of Object.entries(counts)) {
    const floor = floors[metric];
    if (typeof floor === 'number') {
      if (count > floor)
        failures.push(`${metric}: ${count} drift finding(s) > floor ${floor}`);
      else if (count < floor)
        notices.push(
          `${metric}: ${count} < floor ${floor}; lock the shrink with --update`
        );
    } else if (floor === null) {
      if (count > 0)
        notices.push(
          `${metric}: ${count} advisory finding(s); arm a numeric floor when this surface captures populated same-mode screens`
        );
    } else if (count > 0) {
      // An unlisted metric enforces at floor zero: the baseline must grow in
      // the same PR as the detector that emits the metric.
      failures.push(
        `${metric}: ${count} drift finding(s) > floor 0 (unbaselined)`
      );
    }
  }
  return { ok: failures.length === 0, counts, failures, notices };
}

/**
 * Read the capture's report and the checked-in baseline and evaluate the
 * ratchet. Pure I/O, no logging — the capture script prints the annotations.
 * @returns {{ok: boolean, counts: Record<string, number>, failures: string[], notices: string[]}}
 */
export function runShellGeometryGate({
  reportPath,
  baselinePath = join(REPO_ROOT, BASELINE_PATH),
}) {
  let baseline = null;
  if (existsSync(baselinePath)) {
    try {
      baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    } catch (error) {
      return {
        ok: false,
        counts: {},
        failures: [
          `baseline ${BASELINE_PATH} is not valid JSON: ${error.message}`,
        ],
        notices: [],
      };
    }
  }
  if (!baseline)
    return {
      ok: false,
      counts: {},
      failures: [
        `baseline ${BASELINE_PATH} is missing; deleting it is a gate weakening (JOV-16595)`,
      ],
      notices: [],
    };
  if (!existsSync(reportPath))
    return {
      ok: false,
      counts: {},
      failures: [
        `shell-geometry.json is missing at ${reportPath}; the capture must write it before the ratchet runs (JOV-16595)`,
      ],
      notices: [],
    };
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, 'utf8'));
  } catch (error) {
    return {
      ok: false,
      counts: {},
      failures: [`shell-geometry.json is not valid JSON: ${error.message}`],
      notices: [],
    };
  }
  return evaluateShellGeometry({ report, baseline });
}

/**
 * Pure --update writer: numeric floors follow the measured counts (down or,
 * with a justification, up); `null` advisory floors are never armed here.
 * @returns {{floors: Record<string, number | null>, raised: string[], lowered: string[], refused: string[]}}
 */
export function nextFloors({ counts, floors, allowRaise = false }) {
  const raised = [];
  const lowered = [];
  const refused = [];
  const next = { ...floors };
  for (const [metric, floor] of Object.entries(floors)) {
    if (typeof floor !== 'number') continue;
    const count = counts[metric] ?? 0;
    if (count === floor) continue;
    if (count < floor) {
      next[metric] = count;
      lowered.push(`${metric} ${floor} -> ${count}`);
    } else if (allowRaise) {
      next[metric] = count;
      raised.push(`${metric} ${floor} -> ${count}`);
    } else {
      refused.push(`${metric} ${floor} -> ${count}`);
    }
  }
  return { floors: next, raised, lowered, refused };
}

function main(argv = process.argv.slice(2)) {
  const reportArg = argv.includes('--report')
    ? argv[argv.indexOf('--report') + 1]
    : join(
        process.env.PR_VISUAL_OUT || 'pr-visual-artifacts',
        'shell-geometry.json'
      );
  const baselinePath = join(REPO_ROOT, BASELINE_PATH);
  const update = argv.includes('--update');
  const allowRaiseArg = argv.indexOf('--allow-raise');
  const justification =
    allowRaiseArg >= 0 ? String(argv[allowRaiseArg + 1] ?? '') : '';

  let baseline;
  try {
    baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  } catch {
    console.error(
      `::error::Shell geometry baseline is missing or unreadable at ${BASELINE_PATH} (JOV-16595). Check the ratchet baseline in; deleting it is a gate weakening.`
    );
    return 1;
  }
  const result = runShellGeometryGate({ reportPath: reportArg, baselinePath });
  if (update) {
    const { floors, raised, lowered, refused } = nextFloors({
      counts: result.counts,
      floors: baseline.floors ?? {},
      allowRaise: justification.length >= 8,
    });
    if (refused.length > 0) {
      console.error(
        `::error::Refusing to raise shell geometry floors (${refused.join(', ')}). Fix the shell primitive, or re-run with --allow-raise '<justification>'.`
      );
      return 1;
    }
    for (const metric of Object.keys(result.counts)) {
      if (!(metric in (baseline.floors ?? {})))
        console.error(
          `::warning::Metric ${metric} has no baseline floor; add one to ${BASELINE_PATH} explicitly.`
        );
    }
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ ...baseline, floors }, null, 2)}\n`
    );
    console.log(
      `Shell geometry baseline written (${lowered.length} lowered${raised.length ? `, ${raised.length} raised with justification` : ''}).`
    );
    return 0;
  }

  for (const notice of result.notices)
    console.error(`::warning::Shell geometry (JOV-16595): ${notice}`);
  if (!result.ok) {
    console.error(
      `::error::Rendered shell geometry drifts beyond the JOV-16595 baseline: ${result.failures.join('; ')}. Fix the shell primitive (never per page, ASR-058), or lock relief with 'node .github/scripts/pr-visual-shell-geometry-gate.mjs --update --allow-raise "<justification>"'.`
    );
    return 1;
  }
  console.log(
    `Shell geometry ratchet holds (JOV-16595): ${
      Object.entries(result.counts)
        .map(([m, c]) => `${m}=${c}`)
        .join(', ') || 'no drift findings'
    }.`
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main();
}
