import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  attachForecasts,
  forecastMetric,
  missingForecasts,
} from '../factory-ratchet-forecast.mjs';
import { harnessLockInSeed } from '../factory-ratchet-named.mjs';
import {
  buildRegistry,
  checkRegistry,
  discoverRatchetPaths,
  emitRegistry,
  isRatchetPath,
  loadRegistry,
  missingRegistrations,
  NAMED_METRIC_IDS,
  REGISTRY_PATH,
  staleLiveMetrics,
  validateRegistry,
} from '../factory-ratchet-registry.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('factory ratchet registry', () => {
  it('treats ratchet lockfiles and design-system baselines as ratchets', () => {
    expect(isRatchetPath('scripts/lib/ai-call-guard.ratchet.json')).toBe(true);
    expect(
      isRatchetPath(
        'apps/web/tests/unit/design-system/design-system-compile.baseline.json'
      )
    ).toBe(true);
    expect(isRatchetPath('scripts/lib/__tests__/foo.ratchet.json')).toBe(false);
    expect(isRatchetPath(REGISTRY_PATH)).toBe(false);
    expect(isRatchetPath('.github/factory/ratchet-candidates.json')).toBe(
      false
    );
  });

  it('registers every discovered ratchet on this checkout', () => {
    const errors = checkRegistry(repoRoot);
    expect(errors).toEqual([]);
    const discovered = discoverRatchetPaths(repoRoot);
    expect(discovered.length).toBeGreaterThan(20);
  });

  it('fails when a discovered ratchet is missing from the registry', () => {
    const registry = buildRegistry(repoRoot);
    const discovered = [
      ...discoverRatchetPaths(repoRoot),
      'scripts/lib/brand-new-guard.ratchet.json',
    ];
    expect(missingRegistrations(registry, discovered)).toEqual([
      'scripts/lib/brand-new-guard.ratchet.json',
    ]);
  });

  it('fails when a named metric is missing', () => {
    const registry = buildRegistry(repoRoot);
    registry.entries = registry.entries.filter(
      entry => entry.id !== 'mq-failure-rate'
    );
    expect(validateRegistry(registry).join('\n')).toContain(
      'named metric mq-failure-rate is not registered'
    );
  });

  it('fails when a live metric is older than its SLA', () => {
    const registry = buildRegistry(repoRoot);
    const future = Date.parse('2027-02-01T00:00:00.000Z');
    const stale = staleLiveMetrics(registry, repoRoot, future);
    expect(stale.map(item => item.id)).toEqual(
      expect.arrayContaining([
        ...NAMED_METRIC_IDS.filter(id =>
          ['merges-per-hour-7d', 'mq-failure-rate', 'pr-check-time'].includes(
            id
          )
        ),
      ])
    );
  });

  it('emits named metrics the factory board and Ovie can read', () => {
    const registry = loadRegistry(repoRoot);
    const emit = emitRegistry(registry, repoRoot);
    expect(emit.namedMetrics.map(entry => entry.id)).toEqual([
      ...NAMED_METRIC_IDS,
    ]);
    expect(emit.ovie.schema).toBe('jovie.factory-ratchets.ovie/v1');
    expect(emit.ovie.metrics).toHaveLength(NAMED_METRIC_IDS.length);
    expect(emit.namedMetrics[0].forecast.verdict).toMatch(/hit|miss/);
    expect(emit.ovie.metrics[0].verdict).toMatch(/hit|miss/);
    expect(emit.initiatives.length).toBeGreaterThan(2);
    expect(emit.redFlagThreshold.method).toBe('z-score');
    expect(emit.redFlagThreshold.z).toBe(3);
    const merges24h = emit.namedMetrics.find(
      entry => entry.id === 'merges-per-hour-24h'
    );
    const decidedRed24h = emit.namedMetrics.find(
      entry => entry.id === 'required-gate-decided-red-24h'
    );
    const decidedRed7d = emit.namedMetrics.find(
      entry => entry.id === 'required-gate-decided-red-7d'
    );
    expect(merges24h?.current).toBe(1.875);
    expect(merges24h?.target).toBe(3.5);
    expect(merges24h?.forecast.verdict).toBe('miss');
    expect(decidedRed24h?.current).toBe(0.135);
    expect(decidedRed24h?.target).toBe(0.1);
    expect(decidedRed24h?.measures).toContain(
      'Advisory Storybook is not a required-gate failure'
    );
    expect(decidedRed7d?.current).toBe(0.157);
    expect(decidedRed7d?.target).toBe(0.1);
    expect(checkRegistry(repoRoot)).toEqual([]);
  });

  it('hydrates named currents from producer snapshots before forecasting', () => {
    const registry = loadRegistry(repoRoot);
    const mq = registry.entries.find(entry => entry.id === 'mq-failure-rate');
    mq.current = 0.99;
    const hydrated = attachForecasts(
      registry,
      repoRoot,
      Date.parse('2026-12-31T01:30:00.000Z')
    );
    const live = hydrated.entries.find(entry => entry.id === 'mq-failure-rate');
    expect(live?.current).not.toBe(0.99);
  });

  it('projects structured check-time targets without a scalar miss', () => {
    const forecast = forecastMetric(
      {
        id: 'pr-check-time',
        direction: 'lower',
        current: {
          pullRequestSeconds: 600,
          mergeGroupSeconds: 745,
          measurementGap: false,
        },
        target: { pullRequestSeconds: 900, mergeGroupSeconds: 1200 },
        targetDate: '2027-02-01',
      },
      {
        samples: {
          'pr-check-time': {
            prior: { pullRequestSeconds: 600, mergeGroupSeconds: 745 },
          },
        },
      },
      Date.parse('2026-12-31T00:00:00.000Z')
    );
    expect(forecast.verdict).toBe('hit');
    expect(forecast.projected).toMatchObject({
      pullRequestSeconds: 600,
      mergeGroupSeconds: 745,
    });
  });

  it('fails when a metric has no forecast', () => {
    const registry = loadRegistry(repoRoot);
    delete registry.entries[0].forecast;
    expect(missingForecasts(registry).join('\n')).toContain(
      'forecast is required'
    );
  });

  it('counts an empty harness rows array as zero', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-empty-rows-'));
    mkdirSync(join(dir, 'docs/metrics'), { recursive: true });
    writeFileSync(
      join(dir, 'docs/metrics/factory-harness-lock-in.json'),
      JSON.stringify({ rows: [], at: '2026-01-01T00:00:00.000Z' })
    );
    expect(harnessLockInSeed(dir, '2026-01-01T00:00:00.000Z').current).toBe(0);
  });

  it('does not raise the harness lock-in ceiling above the prior registry', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-ceiling-'));
    mkdirSync(join(dir, 'docs/metrics'), { recursive: true });
    writeFileSync(
      join(dir, 'docs/metrics/factory-harness-lock-in.json'),
      JSON.stringify({
        rows: ['a', 'b', 'c'],
        lockedCeiling: 9,
        at: '2026-01-01T00:00:00.000Z',
      })
    );
    const prior = {
      entries: [{ id: 'harness-lock-in-rows', lockedCeiling: 2 }],
    };
    expect(harnessLockInSeed(dir, '2026-01-01T00:00:00.000Z', prior)).toEqual(
      expect.objectContaining({ current: 3, lockedCeiling: 2 })
    );
  });
});
