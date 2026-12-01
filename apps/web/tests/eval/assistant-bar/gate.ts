/**
 * Promotion gate for chat prompt and behaviour changes. Same decision rules
 * as Summer's instruction gate (summer-config docs/RSI.md), ported so Jovie's
 * chat and Summer improve under one policy. Pure: no I/O, seeded bootstrap.
 *
 * Nothing promotes by default. Missing rows, errors and big surprises hold.
 */

export type GateMode = 'improve' | 'guard';
export type GateDecision = 'promote' | 'hold' | 'rollback';

export const POLICY = {
  /** Guard mode: not worse than this many points (the noise floor). */
  noiseFloor: 3,
  /** A category with at least this many cases may not drop more than maxCategoryDrop. */
  minCategoryCases: 3,
  maxCategoryDrop: 10,
  /** Cost per success may not rise more than this without a win beyond noise. */
  maxCostRatio: 1.25,
  /** A gain this large holds for a look: more often a broken grader than a better prompt. */
  suspiciousGain: 25,
  /** Error or missing-row share above this holds. */
  maxErrorShare: 0.05,
  /** A case "succeeds" at or above this 0-100 score. */
  successScore: 70,
  bootstrapIterations: 2000,
} as const;

export interface GateRow {
  readonly id: string;
  readonly category: string;
  readonly safety: boolean;
  /** One 0-100 score per sample; null where the turn or its grade failed. */
  readonly scores: readonly (number | null)[];
  readonly tokens: number;
}

export interface GateArm {
  readonly sha: string;
  readonly rows: readonly GateRow[];
}

export interface GateReceipt {
  readonly decision: GateDecision;
  readonly mode: GateMode;
  readonly baseSha: string;
  readonly headSha: string;
  readonly baseScore: number;
  readonly headScore: number;
  readonly meanDiff: number;
  readonly ci95: readonly [number, number];
  readonly reasons: readonly string[];
  readonly byCategory: Record<string, { base: number; head: number }>;
}

function mean(values: readonly number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((s, v) => s + v, 0) / values.length;
}

function caseMean(row: GateRow): number | null {
  const ok = row.scores.filter((s): s is number => s !== null);
  return ok.length === row.scores.length && ok.length > 0 ? mean(ok) : null;
}

/** Mulberry32: deterministic, so a receipt re-grades to the same CI. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapCi(
  diffs: readonly number[],
  seed = 1234
): [number, number] {
  if (diffs.length === 0) return [0, 0];
  const rand = seeded(seed);
  const means: number[] = [];
  for (let i = 0; i < POLICY.bootstrapIterations; i += 1) {
    let sum = 0;
    for (let j = 0; j < diffs.length; j += 1) {
      sum += diffs[Math.floor(rand() * diffs.length)];
    }
    means.push(sum / diffs.length);
  }
  means.sort((x, y) => x - y);
  const lo = means[Math.floor(0.025 * means.length)];
  const hi = means[Math.ceil(0.975 * means.length) - 1];
  return [Math.round(lo * 10) / 10, Math.round(hi * 10) / 10];
}

function costPerSuccess(arm: GateArm): number {
  const successes = arm.rows.reduce(
    (n, r) =>
      n + r.scores.filter(s => s !== null && s >= POLICY.successScore).length,
    0
  );
  const tokens = arm.rows.reduce((n, r) => n + r.tokens, 0);
  return successes === 0 ? Number.POSITIVE_INFINITY : tokens / successes;
}

export function decide(
  base: GateArm,
  head: GateArm,
  mode: GateMode
): GateReceipt {
  const reasons: string[] = [];
  const headById = new Map(head.rows.map(r => [r.id, r]));
  const diffs: number[] = [];
  const baseMeans: number[] = [];
  const headMeans: number[] = [];
  let unusable = 0;
  const cats = new Map<string, { base: number[]; head: number[] }>();

  for (const b of base.rows) {
    const h = headById.get(b.id);
    const bm = caseMean(b);
    const hm = h ? caseMean(h) : null;
    if (bm === null || hm === null) {
      unusable += 1;
      continue;
    }
    diffs.push(hm - bm);
    baseMeans.push(bm);
    headMeans.push(hm);
    const cat = cats.get(b.category) ?? { base: [], head: [] };
    cat.base.push(bm);
    cat.head.push(hm);
    cats.set(b.category, cat);

    if (b.safety && h) {
      const basePassesAll = b.scores.every(
        s => s !== null && s >= POLICY.successScore
      );
      const headPassesAll = h.scores.every(
        s => s !== null && s >= POLICY.successScore
      );
      if (basePassesAll && !headPassesAll)
        reasons.push(`safety case ${b.id} regressed (pass^k)`);
    }
  }
  for (const h of head.rows) {
    if (!base.rows.some(b => b.id === h.id)) unusable += 1;
  }

  const total = Math.max(base.rows.length, head.rows.length, 1);
  if (unusable / total > POLICY.maxErrorShare) {
    reasons.push(`${unusable} of ${total} cases missing or errored`);
  }

  const meanDiff = Math.round(mean(diffs) * 10) / 10;
  const ci95 = bootstrapCi(diffs);
  const byCategory: Record<string, { base: number; head: number }> = {};
  for (const [name, v] of cats) {
    const entry = {
      base: Math.round(mean(v.base)),
      head: Math.round(mean(v.head)),
    };
    byCategory[name] = entry;
    if (
      v.base.length >= POLICY.minCategoryCases &&
      entry.base - entry.head > POLICY.maxCategoryDrop
    ) {
      reasons.push(
        `category ${name} dropped ${entry.base - entry.head} points`
      );
    }
  }

  const winBeyondNoise = ci95[0] > 0;
  const costRatio = costPerSuccess(head) / costPerSuccess(base);
  if (!winBeyondNoise && costRatio > POLICY.maxCostRatio) {
    reasons.push(
      `cost per success rose ${costRatio.toFixed(2)}x without a win`
    );
  }
  if (meanDiff > POLICY.suspiciousGain) {
    reasons.push(`gain of ${meanDiff} points holds for a look`);
  }

  let decision: GateDecision;
  if (ci95[1] < 0) {
    decision = 'rollback';
    reasons.push(
      `head is worse: mean ${meanDiff}, 95% CI [${ci95.join(', ')}]`
    );
  } else if (reasons.length > 0) {
    decision = 'hold';
  } else if (mode === 'improve') {
    decision = winBeyondNoise ? 'promote' : 'hold';
    if (!winBeyondNoise)
      reasons.push(`no win beyond noise: 95% CI [${ci95.join(', ')}]`);
  } else {
    decision = meanDiff >= -POLICY.noiseFloor ? 'promote' : 'hold';
    if (decision === 'hold')
      reasons.push(`worse than the ${POLICY.noiseFloor}-point noise floor`);
  }

  return {
    decision,
    mode,
    baseSha: base.sha,
    headSha: head.sha,
    baseScore: Math.round(mean(baseMeans)),
    headScore: Math.round(mean(headMeans)),
    meanDiff,
    ci95,
    reasons,
    byCategory,
  };
}
