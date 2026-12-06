/**
 * Interaction feel ratchet. Reads the receipts tests/feel/interaction-feel.spec.ts
 * wrote, takes the median of the fresh loads per scenario and platform, and
 * judges each metric against the scenario budget and the committed baseline:
 *
 * - within budget: pass;
 * - over budget but no worse than the baseline (plus noise tolerance): known
 *   debt, listed for the paydown job, does not block;
 * - over budget and worse than the baseline, or a new scenario over budget:
 *   a new regression, blocks the pull request.
 *
 * `--write` records the measured values as the baseline. Existing entries only
 * go down; a new scenario is added as measured.
 *
 *   tsx scripts/feel-ratchet.ts --receipts test-results/feel [--write] [--summary out.md]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { FeelWindowSnapshot } from '../tests/feel/feel-probe';
import {
  FEEL_SCENARIOS,
  type FeelBudget,
  type FeelScenario,
} from '../tests/feel/feel-scenarios';

export const FEEL_METRICS = [
  'p95LatencyMs',
  'firstLatencyMs',
  'shift',
  'maxJumpPx',
  'flickers',
  'droppedFrames',
  'maxBlockingMs',
] as const;
export type FeelMetric = (typeof FEEL_METRICS)[number];
export type FeelMetrics = Record<FeelMetric, number> & {
  readonly interactionCount: number;
};

/** A single-frame move of a watched element larger than this is a jump. */
export const JUMP_BUDGET_PX = 4;

export interface FeelReceipt {
  readonly schema: 'jovie.feel-receipt/v1';
  readonly scenarioId: string;
  readonly platform: 'desktop' | 'mobile';
  readonly runIndex: number;
  readonly snapshot: FeelWindowSnapshot;
}

export interface FeelBaseline {
  readonly schema: 'jovie.feel-baseline/v1';
  readonly measuredOn: string;
  readonly entries: Record<string, FeelMetrics>;
}

export type FeelOutcome = 'pass' | 'debt' | 'regression';

export interface FeelFinding {
  readonly key: string;
  readonly metric: FeelMetric | 'coverage';
  readonly outcome: FeelOutcome;
  readonly current: number;
  readonly budget: number;
  readonly baseline: number | undefined;
  readonly detail?: string;
}

function nearestRank(values: readonly number[], quantile: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(quantile * sorted.length) - 1)];
}

function median(values: readonly number[]) {
  return nearestRank(values, 0.5);
}

/** Frames lost while the flow ran, from rAF gaps against the runner's cadence. */
export function droppedFrames(gaps: readonly number[]) {
  if (gaps.length === 0) return 0;
  const cadence = Math.min(34, Math.max(8, median(gaps)));
  let dropped = 0;
  for (const gap of gaps) {
    if (gap > cadence * 1.5) dropped += Math.round(gap / cadence) - 1;
  }
  return dropped;
}

export function metricsFromSnapshot(snapshot: FeelWindowSnapshot): FeelMetrics {
  const latencies = snapshot.interactions.map(entry => entry.latencyMs);
  const moves = snapshot.geometry.filter(event => event.kind === 'move');
  return {
    interactionCount: latencies.length,
    p95LatencyMs: nearestRank(latencies, 0.95),
    firstLatencyMs: latencies[0] ?? 0,
    // Shifts within 500 ms of input count here: CLS drops them, which is how
    // the composer's first-keystroke jump stayed invisible.
    shift:
      Math.round(
        snapshot.layoutShifts.reduce((sum, entry) => sum + entry.value, 0) *
          10000
      ) / 10000,
    maxJumpPx: moves.reduce((max, event) => Math.max(max, event.deltaPx), 0),
    flickers: snapshot.geometry.filter(event => event.kind === 'flicker')
      .length,
    droppedFrames: droppedFrames(snapshot.frameGapsMs),
    maxBlockingMs: snapshot.longFrames.reduce(
      (max, frame) => Math.max(max, frame.blockingMs),
      0
    ),
  };
}

export function medianMetrics(runs: readonly FeelMetrics[]): FeelMetrics {
  const pick = (metric: FeelMetric | 'interactionCount') =>
    median(runs.map(run => run[metric]));
  return {
    interactionCount: pick('interactionCount'),
    p95LatencyMs: pick('p95LatencyMs'),
    firstLatencyMs: pick('firstLatencyMs'),
    shift: pick('shift'),
    maxJumpPx: pick('maxJumpPx'),
    flickers: pick('flickers'),
    droppedFrames: pick('droppedFrames'),
    maxBlockingMs: pick('maxBlockingMs'),
  };
}

export function budgetFor(budget: FeelBudget, metric: FeelMetric) {
  return metric === 'maxJumpPx' ? JUMP_BUDGET_PX : budget[metric];
}

/** Runner noise allowed above the baseline before it counts as worse. */
export function tolerance(metric: FeelMetric, baseline: number) {
  switch (metric) {
    case 'p95LatencyMs':
    case 'firstLatencyMs':
    case 'maxBlockingMs':
      // One frame plus a quarter: CI runners vary by about that much.
      return baseline * 0.25 + 17;
    case 'shift':
      return 0.005;
    case 'maxJumpPx':
      return 2;
    case 'droppedFrames':
      return 2;
    case 'flickers':
      return 0;
  }
}

export function judge(
  key: string,
  scenario: Pick<FeelScenario, 'budget'>,
  current: FeelMetrics,
  baseline: FeelMetrics | undefined,
  { expectsInput = true }: { readonly expectsInput?: boolean } = {}
): FeelFinding[] {
  const findings: FeelFinding[] = [];
  if (expectsInput && current.interactionCount === 0) {
    // A gate that measured nothing must not read as green.
    findings.push({
      key,
      metric: 'coverage',
      outcome: 'regression',
      current: 0,
      budget: 1,
      baseline: undefined,
      detail: 'No interactions were timed; the flow or the probe broke.',
    });
  }
  for (const metric of FEEL_METRICS) {
    const value = current[metric];
    const budget = budgetFor(scenario.budget, metric);
    const known = baseline?.[metric];
    let outcome: FeelOutcome = 'pass';
    if (value > budget) {
      outcome =
        known !== undefined && value <= known + tolerance(metric, known)
          ? 'debt'
          : 'regression';
    }
    findings.push({
      key,
      metric,
      outcome,
      current: value,
      budget,
      baseline: known,
    });
  }
  return findings;
}

export function readReceipts(dir: string): FeelReceipt[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => /\.run\d+\.json$/.test(name))
    .map(
      name => JSON.parse(readFileSync(join(dir, name), 'utf8')) as FeelReceipt
    )
    .filter(receipt => receipt.schema === 'jovie.feel-receipt/v1');
}

export function groupReceipts(receipts: readonly FeelReceipt[]) {
  const groups = new Map<string, FeelMetrics[]>();
  for (const receipt of receipts) {
    const key = `${receipt.scenarioId}.${receipt.platform}`;
    const list = groups.get(key) ?? [];
    list.push(metricsFromSnapshot(receipt.snapshot));
    groups.set(key, list);
  }
  return new Map(
    [...groups].map(([key, runs]) => [key, medianMetrics(runs)] as const)
  );
}

export function evaluate(
  measured: ReadonlyMap<string, FeelMetrics>,
  baseline: FeelBaseline | undefined,
  scenarios: readonly FeelScenario[] = FEEL_SCENARIOS
) {
  const findings: FeelFinding[] = [];
  for (const [key, metrics] of measured) {
    const scenario = scenarios.find(item => key.startsWith(`${item.id}.`));
    if (!scenario) continue;
    findings.push(
      ...judge(key, scenario, metrics, baseline?.entries[key], {
        expectsInput: scenario.expectsInput !== false,
      })
    );
  }
  return findings;
}

/** Shrink-only: existing entries never go up; new scenarios are added. */
export function nextBaseline(
  previous: FeelBaseline | undefined,
  measured: ReadonlyMap<string, FeelMetrics>,
  measuredOn: string
): FeelBaseline {
  const entries: Record<string, FeelMetrics> = { ...(previous?.entries ?? {}) };
  for (const [key, metrics] of measured) {
    const old = entries[key];
    if (!old) {
      entries[key] = metrics;
      continue;
    }
    const merged = { ...old } as Record<string, number>;
    for (const metric of FEEL_METRICS)
      merged[metric] = Math.min(old[metric], metrics[metric]);
    entries[key] = merged as FeelMetrics;
  }
  const sorted = Object.fromEntries(
    Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))
  );
  return {
    schema: 'jovie.feel-baseline/v1',
    measuredOn: previous?.measuredOn ?? measuredOn,
    entries: sorted,
  };
}

const UNITS: Record<FeelMetric, string> = {
  p95LatencyMs: 'ms',
  firstLatencyMs: 'ms',
  shift: '',
  maxJumpPx: 'px',
  flickers: '',
  droppedFrames: '',
  maxBlockingMs: 'ms',
};

export function renderSummary(findings: readonly FeelFinding[]) {
  const regressions = findings.filter(item => item.outcome === 'regression');
  const debt = findings.filter(item => item.outcome === 'debt');
  const line = (item: FeelFinding) =>
    item.metric === 'coverage'
      ? `- **${item.key}**: ${item.detail}`
      : `- **${item.key} ${item.metric}**: ${item.current}${UNITS[item.metric]} (budget ${item.budget}${UNITS[item.metric]}, baseline ${item.baseline ?? 'none'})`;
  const parts = [
    regressions.length
      ? `### Interaction feel: ${regressions.length} new jank regression${regressions.length === 1 ? '' : 's'}`
      : '### Interaction feel: no new jank',
    ...regressions.map(line),
  ];
  if (debt.length) {
    parts.push(
      '',
      `Known debt (over budget, not worse than baseline): ${debt.length}`,
      ...debt.map(line)
    );
  }
  return `${parts.join('\n')}\n`;
}

function argValue(args: readonly string[], flag: string) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

export const DEFAULT_BASELINE_PATH = resolve(
  __dirname,
  '../../../docs/performance/feel/baseline.json'
);

function main(args: readonly string[]) {
  const receiptsDir = argValue(args, '--receipts') ?? 'test-results/feel';
  const baselinePath = argValue(args, '--baseline') ?? DEFAULT_BASELINE_PATH;
  const summaryPath = argValue(args, '--summary');
  const verdictPath = argValue(args, '--verdict');
  const measured = groupReceipts(readReceipts(receiptsDir));
  if (measured.size === 0) {
    process.stderr.write(`No feel receipts in ${receiptsDir}.\n`);
    process.exit(1);
  }
  const baseline = existsSync(baselinePath)
    ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as FeelBaseline)
    : undefined;
  if (args.includes('--write')) {
    const measuredOn =
      argValue(args, '--measured-on') ??
      'pr-visual-review runner: ubuntu-24.04, next start on :3100, synthetic creator-ready';
    // --reset seeds from scratch (first CI seed, or a deliberate re-measure
    // on a new runner class). Otherwise the write is shrink-only.
    const next = nextBaseline(
      args.includes('--reset') ? undefined : baseline,
      measured,
      measuredOn
    );
    writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
    process.stdout.write(
      `Wrote ${Object.keys(next.entries).length} feel baselines.\n`
    );
    return;
  }
  const findings = evaluate(measured, baseline);
  const summary = renderSummary(findings);
  process.stdout.write(summary);
  if (summaryPath) writeFileSync(summaryPath, summary);
  if (verdictPath)
    writeFileSync(
      verdictPath,
      `${JSON.stringify({ schema: 'jovie.feel-verdict/v1', measured: Object.fromEntries(measured), findings }, null, 2)}\n`
    );
  if (findings.some(item => item.outcome === 'regression')) process.exit(1);
}

if (require.main === module) main(process.argv.slice(2));
