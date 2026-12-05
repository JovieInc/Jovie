import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CANONICAL_BUSINESS_KPIS } from '@/lib/analytics/business-kpis';
import { METRIC_DEFINITIONS } from '@/lib/analytics/metric-definitions';
import { CANONICAL_METRICS } from '@/lib/analytics/metrics';

/**
 * canon/metrics.json is the one company metrics registry (JOV-16610). The TS
 * registries are its faces for their families, so their ids must match it.
 */
interface MetricsRegistry {
  readonly families: Record<string, { readonly ids: readonly string[] }>;
  readonly metrics: readonly {
    readonly id: string;
    readonly kpiKey?: string;
  }[];
}

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const registry = JSON.parse(
  readFileSync(join(REPO_ROOT, 'canon/metrics.json'), 'utf8')
) as MetricsRegistry;

const sorted = (ids: Iterable<string>) => [...ids].sort();

describe('canon/metrics.json and the TS metric registries', () => {
  it('lists exactly the CANONICAL_BUSINESS_KPIS ids', () => {
    expect(sorted(registry.families.business_kpis.ids)).toEqual(
      sorted(Object.keys(CANONICAL_BUSINESS_KPIS))
    );
  });

  it('lists exactly the CANONICAL_METRICS ids', () => {
    expect(sorted(registry.families.profile_analytics.ids)).toEqual(
      sorted(Object.keys(CANONICAL_METRICS))
    );
  });

  it('keeps dashboard METRIC_DEFINITIONS inside the registered profile metrics', () => {
    const ids = new Set(registry.families.profile_analytics.ids);
    for (const key of Object.keys(METRIC_DEFINITIONS))
      expect(ids.has(key), key).toBe(true);
  });

  it('binds every company metric kpiKey to a real business KPI', () => {
    const kpis = new Set(Object.keys(CANONICAL_BUSINESS_KPIS));
    for (const metric of registry.metrics)
      if (metric.kpiKey)
        expect(kpis.has(metric.kpiKey), `${metric.id}.kpiKey`).toBe(true);
  });
});
