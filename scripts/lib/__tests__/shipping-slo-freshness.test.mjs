import { describe, expect, it } from 'vitest';
import {
  classifyStageCoverage,
  evaluateSnapshotTrust,
  filterTrustworthyRegressions,
  metricCollectorHealthy,
  sourceDisposition,
} from '../shipping-slo-freshness.mjs';
import {
  ARTIFACT_SPEC_PATTERN,
  parseArtifactSpec,
} from '../stage-artifact-reader.mjs';

const NOW = Date.parse('2026-12-08T12:00:00.000Z');
const iso = ms => new Date(ms).toISOString();

const manifest = {
  entities: {
    shipping: {
      stages: [
        { id: 'issue', status: 'derived', source: 'github-pr', producer: 'x' },
        {
          id: 'worker-start',
          status: 'pushed',
          source: 'lanes-stage-feed',
          producer: 'lanes',
        },
        {
          id: 'prepush-preflight',
          status: 'pushed',
          source: 'preflight-stages.jsonl',
          producer: 'local',
        },
        { id: 'closed', status: 'derived', source: 'github-pr', producer: 'x' },
      ],
      endToEnd: [],
    },
    revenue: {
      stages: [
        {
          id: 'visit',
          status: 'spec',
          source: 'revenue-funnel-timings',
          producer: 'web',
          owner: 'JOV-1',
        },
      ],
      endToEnd: [],
    },
  },
  sources: {
    'github-pr': { kind: 'derived' },
    'lanes-stage-feed': { kind: 'events', url: 'https://example.com/feed' },
    'preflight-stages.jsonl': { kind: 'events', scope: 'local', url: null },
    'revenue-funnel-timings': {
      kind: 'timings',
      url: 'https://example.com/cron',
    },
    'summer-stage-feed': { kind: 'events', url: 'https://example.com/summer' },
  },
};

describe('shipping-slo freshness', () => {
  it('rejects prose artifact specs and accepts strict name/file paths', () => {
    expect(
      ARTIFACT_SPEC_PATTERN.test(
        'stage-events.ndjson next to the watcher state (rolling 28 d'
      )
    ).toBe(false);
    expect(
      parseArtifactSpec('automation-liveness-receipts/stage-events.ndjson')
    ).toEqual({
      name: 'automation-liveness-receipts',
      file: 'stage-events.ndjson',
    });
  });

  it('classifies live vs local-only vs spec stage coverage', () => {
    const timings = {
      coverage: { events: 3 },
      sources: {
        'lanes-stage-feed': { ok: false, error: 'timeout' },
        'preflight-stages.jsonl': { ok: true, status: 'local-only', n: 0 },
        'revenue-funnel-timings': { ok: false, status: 'spec', n: 0 },
      },
      entities: {
        shipping: {
          stages: {
            issue: { '7d': { n: 2, p50: 1, p95: 2 } },
            'worker-start': { '7d': { n: 0, p50: null, p95: null } },
            'prepush-preflight': { '7d': { n: 0, p50: null, p95: null } },
            closed: { '7d': { n: 1, p50: null, p95: null } },
          },
        },
        revenue: {
          stages: { visit: { '7d': { n: 0, p50: null, p95: null } } },
        },
      },
    };
    const { coverage, collection } = classifyStageCoverage(timings, manifest);
    expect(coverage).toMatchObject({
      stagesTotal: 5,
      stagesWithData: 2,
      liveTotal: 3,
      liveWithData: 2,
      liveSourceFailed: 1,
      localOnly: 1,
      spec: 1,
    });
    expect(coverage.liveTotal + coverage.localOnly + coverage.spec).toBe(
      coverage.stagesTotal
    );
    expect(collection.failedSources).toContain('lanes-stage-feed');
    expect(sourceDisposition(manifest.sources['preflight-stages.jsonl'])).toBe(
      'local'
    );
  });

  it('blocks intake regressions when the snapshot is stale or collection is empty', () => {
    const stale = evaluateSnapshotTrust(
      {
        generatedAt: iso(NOW - 40 * 3_600_000),
        sampled: { ciRuns: 10, mergedPrs: 5 },
      },
      { nowMs: NOW }
    );
    expect(stale.trustworthy).toBe(false);
    expect(stale.reason).toBe('stale_snapshot');

    const empty = evaluateSnapshotTrust(
      { generatedAt: iso(NOW - 1_000), sampled: { ciRuns: 0, mergedPrs: 0 } },
      { nowMs: NOW }
    );
    expect(empty.reason).toBe('empty_collection');

    const report = {
      generatedAt: iso(NOW - 1_000),
      sampled: { ciRuns: 20, mergedPrs: 40 },
      collection: { status: 'failed', coreOk: false },
      evaluation: {
        regressions: [
          { key: 'merge_queue.ejection_rate', changeFraction: 0.5 },
          { key: 'lead_time.other.p95', changeFraction: 0.3 },
        ],
      },
    };
    const filtered = filterTrustworthyRegressions(report, { nowMs: NOW });
    expect(filtered.trust.trustworthy).toBe(false);
    expect(filtered.regressions).toHaveLength(0);
    expect(filtered.suppressed).toHaveLength(2);
  });

  it('suppresses production-lag regressions when the controller collector failed', () => {
    const report = {
      generatedAt: iso(NOW - 1_000),
      sampled: { ciRuns: 10, mergedPrs: 10, productionControllerRuns: 0 },
      stageTimings: {
        sources: { 'github-controller': { ok: false, error: 'timeout' } },
      },
      evaluation: { regressions: [] },
    };
    expect(
      metricCollectorHealthy('production_lag.merged_to_verified.p95', report)
    ).toBe(false);
    expect(metricCollectorHealthy('merge_queue.wait.p95', report)).toBe(true);
  });
});
