import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  costMetricSeeds,
  costRedFlag,
  lockCostLevel,
  publicCostMetricsViolations,
  shrinkOnlyCeiling,
} from '../factory-cost-ratchets.mjs';
import {
  COST_METRIC_IDS,
  emitRegistry,
  loadRegistry,
} from '../factory-ratchet-registry.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fixturePrivate = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/jovie-private'
);
process.env.JOVIE_PRIVATE_DIR = fixturePrivate;

describe('factory cost ratchets', () => {
  it('rejects vendor spend committed in the public metrics file', () => {
    expect(publicCostMetricsViolations(repoRoot)).toEqual([]);
  });
  it('registers Vercel, Neon, CI minutes, and model/API with budgets and projections', () => {
    const costs = costMetricSeeds(repoRoot, '2026-12-31T09:42:00.000Z');
    expect(costs.map(entry => entry.id)).toEqual([...COST_METRIC_IDS]);
    const vercel = costs.find(entry => entry.id === 'cost-vercel-team');
    const neon = costs.find(entry => entry.id === 'cost-neon-org');
    const ci = costs.find(entry => entry.id === 'cost-ci-minutes');
    const model = costs.find(entry => entry.id === 'cost-model-api');
    expect(vercel?.budget).toBe(250);
    expect(vercel?.current).toBe(129.08);
    expect(vercel?.forecast.projected).toBeGreaterThan(250);
    expect(vercel?.forecast.targetDate).toBe('2027-01-13');
    expect(vercel?.linearIssue).toBe('JOV-18534');
    expect(neon?.linearIssue).toBe('JOV-18535');
    expect(model?.linearIssue).toBe('JOV-18536');
    expect(ci?.linearIssue ?? null).toBeNull();
    expect(neon?.budget).toBe(70);
    expect(neon?.current).toBe(69.51);
    expect(neon?.forecast.projected).toBeGreaterThan(70);
    expect(ci?.current).toBeNull();
    expect(ci?.budget).toBe(392973);
    expect(model?.budget).toBe(100);
    expect(model?.current).toBe(163.19);
    const cdn = costs.find(entry => entry.id === 'cost-prod-cdn-requests');
    const blob = costs.find(entry => entry.id === 'cost-summer-blob-ops');
    const dailyUsd = costs.find(
      entry => entry.id === 'cost-cdn-observability-usd'
    );
    expect(cdn?.current).toBe(498579);
    expect(cdn?.lockRule).toBe('shrink-only');
    expect(cdn?.lockedCeiling).toBe(498579);
    expect(cdn?.forecast.projected).toBe(658110);
    expect(blob?.current).toBe(358363);
    expect(blob?.forecast.projected).toBe(1064850);
    expect(dailyUsd?.current).toBe(3.37);
    expect(dailyUsd?.forecast.projected).toBe(5.47);
  });

  it('flags over budget or projected over and halves the higher figure', () => {
    const over = costRedFlag({
      budget: 100,
      current: 120,
      forecast: { projected: 130 },
    });
    expect(over).toEqual({
      flag: true,
      reason: 'over_budget',
      cutTarget: 65,
    });
    const projected = costRedFlag({
      budget: 250,
      current: 129.08,
      forecast: { projected: 273.4 },
    });
    expect(projected.flag).toBe(true);
    expect(projected.reason).toBe('projected_over');
    expect(projected.cutTarget).toBe(136.7);
  });

  it('does not treat unknown spend as zero or as a red flag', () => {
    expect(
      costRedFlag({
        budget: 392973,
        current: null,
        forecast: { projected: null },
      })
    ).toEqual({ flag: false, reason: 'unknown', cutTarget: null });
    const seeds = costMetricSeeds(repoRoot, '2026-12-31T07:32:00.000Z');
    const ci = seeds.find(entry => entry.id === 'cost-ci-minutes');
    expect(ci?.current).toBeNull();
    expect(ci?.redFlag.flag).toBe(false);
    expect(ci?.forecast.reason).toBe('measurement_gap');
  });

  it('locks a landed cut shrink-only and leaves spend caps unchanged', () => {
    expect(shrinkOnlyCeiling(498579, 650000)).toBe(498579);
    expect(lockCostLevel(null, 136.7)).toEqual({ ok: true, ceiling: 136.7 });
    expect(lockCostLevel(136.7, 120)).toEqual({ ok: true, ceiling: 120 });
    expect(lockCostLevel(120, 130).ok).toBe(false);
    const vercel = costMetricSeeds(repoRoot, '2026-12-31T07:32:00.000Z').find(
      entry => entry.id === 'cost-vercel-team'
    );
    expect(vercel?.budget).toBe(250);
    expect(vercel?.billingChange).toBe('tim-only');
    expect(vercel?.swarm).toBe('held');
  });

  it('emits cost metrics for the board without rewriting named forecasts', () => {
    const registry = loadRegistry(repoRoot);
    const withSpend = {
      ...registry,
      entries: [
        ...registry.entries.filter(entry => entry.kind !== 'cost'),
        ...costMetricSeeds(repoRoot, registry.updatedAt),
      ],
    };
    const emit = emitRegistry(withSpend, repoRoot);
    expect(emit.costMetrics.map(entry => entry.id)).toEqual([
      ...COST_METRIC_IDS,
    ]);
    expect(
      emit.namedMetrics.find(entry => entry.id === 'merges-per-hour-24h')
        ?.target
    ).toBe(3.5);
    const vercel = emit.costMetrics.find(
      entry => entry.id === 'cost-vercel-team'
    );
    expect(vercel?.redFlag.flag).toBe(true);
    expect(vercel?.redFlag.cutTarget).toBe(136.7);
  });
});
