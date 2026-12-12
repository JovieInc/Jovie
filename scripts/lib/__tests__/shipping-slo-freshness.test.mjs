import { describe, expect, it } from 'vitest';
import { buildReport, markdownSummary } from '../../shipping-slo-report.mjs';
import { DEFAULT_THRESHOLDS, METRIC_DEFS } from '../shipping-slo.mjs';
import {
  buildSnapshotFreshness,
  SNAPSHOT_CADENCE_SECONDS,
  SNAPSHOT_STALE_AFTER_SECONDS,
} from '../shipping-slo-freshness.mjs';

const NOW = Date.parse('2026-09-28T00:00:00Z');
const HOUR = 3_600_000;

const seedBaseline = () => ({
  schemaVersion: 1,
  thresholds: { ...DEFAULT_THRESHOLDS },
  metrics: Object.fromEntries(
    METRIC_DEFS.filter(d => !d.unsupported).map(d => [
      d.key,
      { value: 100, unit: d.unit, direction: d.direction },
    ])
  ),
  history: [],
});

const emptyRaw = () => ({
  runs: { pull_request: [], merge_group: [], main: [] },
  mergedPrs: [],
  timelines: {},
});

describe('buildSnapshotFreshness', () => {
  it('states the cadence and the stale-after contract', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: new Date(NOW).toISOString(),
    });
    expect(freshness.cadenceSeconds).toBe(SNAPSHOT_CADENCE_SECONDS);
    expect(freshness.staleAfterSeconds).toBe(SNAPSHOT_STALE_AFTER_SECONDS);
    expect(freshness.expiresAt).toBe(
      new Date(NOW + SNAPSHOT_STALE_AFTER_SECONDS * 1000).toISOString()
    );
  });

  it('reports unmeasured gap and misses as null, never zero', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: '2026-09-28T00:00:00.000Z',
    });
    expect(freshness.previousCollectedAt).toBeNull();
    expect(freshness.gapSeconds).toBeNull();
    expect(freshness.gapExceededStaleAfter).toBeNull();
    expect(freshness.missedCollections).toBeNull();
    expect(freshness.collection.status).toBe('collected');
    expect(freshness.collection.unavailableSources).toEqual([]);
  });

  it('does not count a same-day replacement as a missed collection', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: '2026-09-28T08:00:00.000Z',
      previousCollectedAt: '2026-09-27T07:13:00.000Z',
    });
    expect(freshness.gapSeconds).toBe(25 * 3600 - 13 * 60);
    expect(freshness.gapExceededStaleAfter).toBe(false);
    expect(freshness.missedCollections).toBe(0);
  });

  it('counts a snapshot that aged past the cadence as missed', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: '2026-09-28T00:00:00.000Z',
      previousCollectedAt: '2026-09-25T00:00:00.000Z',
    });
    expect(freshness.gapSeconds).toBe(72 * 3600);
    expect(freshness.gapExceededStaleAfter).toBe(true);
    expect(freshness.missedCollections).toBe(2);
  });

  it('leaves a future-dated previous snapshot unmeasured instead of negative', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: '2026-09-28T00:00:00.000Z',
      previousCollectedAt: '2026-09-29T00:00:00.000Z',
    });
    expect(freshness.gapSeconds).toBeNull();
    expect(freshness.missedCollections).toBeNull();
  });

  it('names the sources a partial collection could not read', () => {
    const freshness = buildSnapshotFreshness({
      collectedAt: '2026-09-28T00:00:00.000Z',
      collectionId: '48142398464/1',
      event: 'schedule',
      unavailableSources: ['stage-timings'],
    });
    expect(freshness.collection).toEqual({
      status: 'partial',
      unavailableSources: ['stage-timings'],
      collectionId: '48142398464/1',
      event: 'schedule',
    });
  });
});

describe('snapshot freshness on the published report', () => {
  it('rides with the gist block so a cancelled run reads as stale', () => {
    const report = buildReport(emptyRaw(), seedBaseline(), {
      now: NOW,
      previousSnapshotAt: new Date(NOW - 48 * HOUR).toISOString(),
      event: 'schedule',
      collectionId: '48142398464/1',
      unavailableSources: ['stage-timings'],
      queueEjection: { queue_ejection_recurring_class_count: 0 },
    });
    const { freshness } = report.gistSlo;
    expect(freshness.collectedAt).toBe('2026-09-28T00:00:00.000Z');
    expect(freshness.expiresAt).toBe('2026-09-29T06:00:00.000Z');
    expect(freshness.gapSeconds).toBe(48 * 3600);
    expect(freshness.gapExceededStaleAfter).toBe(true);
    expect(freshness.missedCollections).toBe(1);
    expect(freshness.collection.status).toBe('partial');
  });

  it('carries no gap on a first run', () => {
    const report = buildReport(emptyRaw(), seedBaseline(), {
      now: NOW,
      queueEjection: { queue_ejection_recurring_class_count: 0 },
    });
    expect(report.gistSlo.freshness.gapSeconds).toBeNull();
    expect(report.gistSlo.freshness.collection.status).toBe('collected');
  });

  it('reports a missing queue-ejection snapshot without converting empty to unavailable', () => {
    const missing = buildReport(emptyRaw(), seedBaseline(), { now: NOW });
    expect(missing.flat['queue_ejection.recurring_class_count']).toBeNull();
    expect(missing.gistSlo.freshness.collection).toMatchObject({
      status: 'partial',
      unavailableSources: ['queue-ejection-ledger'],
    });

    const empty = buildReport(emptyRaw(), seedBaseline(), {
      now: NOW,
      queueEjection: { queue_ejection_recurring_class_count: 0 },
    });
    expect(empty.flat['queue_ejection.recurring_class_count']).toBe(0);
    expect(empty.gistSlo.freshness.collection.unavailableSources).not.toContain(
      'queue-ejection-ledger'
    );

    const deferred = buildReport(emptyRaw(), seedBaseline(), {
      now: NOW,
      queueEjection: {
        queue_ejection_recurring_class_count: 0,
        deferred: 'budget-deferred',
      },
    });
    expect(deferred.flat['queue_ejection.recurring_class_count']).toBeNull();
    expect(deferred.gistSlo.freshness.collection.unavailableSources).toContain(
      'queue-ejection-ledger'
    );
  });

  it('leads the run summary with the freshness contract and the gap', () => {
    const report = buildReport(emptyRaw(), seedBaseline(), {
      now: NOW,
      previousSnapshotAt: new Date(NOW - 48 * HOUR).toISOString(),
      event: 'schedule',
      collectionId: '48142398464/1',
      unavailableSources: ['review-escapes'],
      queueEjection: { queue_ejection_recurring_class_count: 0 },
    });
    const head = markdownSummary(report).split('\n')[2];
    expect(head).toContain('**Snapshot freshness:**');
    expect(head).toContain('previous snapshot 48.0h old');
    expect(head).toContain('a scheduled run published nothing');
    expect(head).toContain('1 whole daily collection skipped');
    expect(head).toContain('partial collection, missing review-escapes');
  });
});
