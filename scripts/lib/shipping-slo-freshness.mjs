/**
 * Shipping SLO freshness, collector health, and stage coverage classification
 * (JOV-6783 / JOV-16429).
 *
 * Scoreboard rule:
 *   - Red means a trustworthy check failed.
 *   - Missing, stale, or collector-failed means fix the measurement before
 *     letting it reprioritize the team or file ranked regressions.
 */

export const SLO_FRESHNESS_MAX_AGE_MS = 36 * 3_600_000;
export const STAGE_FRESHNESS_MAX_AGE_MS = 36 * 3_600_000;

/**
 * Determine whether a manifest source is remotely collectable in CI, local-only,
 * or unwired spec/gap.
 */
export function sourceDisposition(source) {
  if (!source || typeof source !== 'object') return 'spec';
  if (source.kind === 'derived') return 'remote';
  if (source.scope === 'local') return 'local';
  if (source.url || source.artifact) return 'remote';
  return 'spec';
}

/**
 * Classify every stage in the manifest into mutually exclusive coverage buckets
 * that strictly reconcile (`liveTotal + localOnly + spec + gap + retired === stagesTotal`)
 * and summarize collector source health.
 */
export function classifyStageCoverage(timings, manifest) {
  const manifestSources = manifest?.sources ?? {};
  const recordedSources = timings?.sources ?? {};

  let stagesTotal = 0;
  let stagesWithData = 0;
  let liveTotal = 0;
  let liveWithData = 0;
  let liveZeroIdle = 0;
  let liveSourceFailed = 0;
  let liveSourcePartial = 0;
  let localOnly = 0;
  let spec = 0;
  let gap = 0;
  let retired = 0;

  for (const [type, entity] of Object.entries(manifest?.entities ?? {})) {
    for (const stage of entity?.stages ?? []) {
      stagesTotal += 1;
      const row = timings?.entities?.[type]?.stages?.[stage.id];
      const hasData = Boolean(
        row &&
          ['24h', '7d', '28d'].some(w => {
            const cell = row[w];
            const n = Array.isArray(cell) ? cell[0] : cell?.n;
            return typeof n === 'number' && n > 0;
          })
      );
      if (hasData) stagesWithData += 1;

      if (stage.status === 'retired') {
        retired += 1;
        continue;
      }
      if (stage.status === 'gap') {
        gap += 1;
        continue;
      }
      if (stage.status === 'spec') {
        spec += 1;
        continue;
      }
      const manifestSource = manifestSources[stage.source];
      if (sourceDisposition(manifestSource) === 'local') {
        localOnly += 1;
        continue;
      }

      liveTotal += 1;
      const sourceRecord = recordedSources[stage.source];
      const failed = sourceRecord && sourceRecord.ok === false;
      const partial = Boolean(
        sourceRecord &&
          sourceRecord.ok !== false &&
          (sourceRecord.partial === true ||
            (Array.isArray(sourceRecord.partial) &&
              sourceRecord.partial.length > 0))
      );
      if (hasData) liveWithData += 1;
      else if (failed) liveSourceFailed += 1;
      else liveZeroIdle += 1;
      if (partial) liveSourcePartial += 1;
    }
  }

  let sourcesTotal = 0;
  let sourcesOk = 0;
  let sourcesPartial = 0;
  let sourcesFailed = 0;
  let sourcesLocal = 0;
  let sourcesSpec = 0;
  const failedSources = [];
  const partialSources = [];

  for (const [id, record] of Object.entries(recordedSources)) {
    sourcesTotal += 1;
    const status = record?.status;
    const disp = sourceDisposition(manifestSources[id]);
    if (status === 'local-only' || disp === 'local') {
      sourcesLocal += 1;
      continue;
    }
    if (status === 'spec' || disp === 'spec') {
      sourcesSpec += 1;
      continue;
    }
    if (record?.ok === false) {
      sourcesFailed += 1;
      failedSources.push(id);
      continue;
    }
    const isPartial = Boolean(
      record?.partial === true ||
        (Array.isArray(record?.partial) && record.partial.length > 0)
    );
    if (isPartial) {
      sourcesPartial += 1;
      partialSources.push(id);
    } else {
      sourcesOk += 1;
    }
  }

  const remoteTracked = sourcesOk + sourcesPartial + sourcesFailed;
  const collectorStatus =
    remoteTracked === 0
      ? 'complete'
      : sourcesFailed > 0 && sourcesOk === 0 && sourcesPartial === 0
        ? 'failed'
        : sourcesFailed > 0 || sourcesPartial > 0
          ? 'partial'
          : 'complete';

  return {
    coverage: {
      stagesTotal,
      stagesWithData,
      liveTotal,
      liveWithData,
      liveZeroIdle,
      liveSourceFailed,
      liveSourcePartial,
      localOnly,
      spec,
      gap,
      retired,
      events: timings?.coverage?.events ?? 0,
    },
    collection: {
      status: collectorStatus,
      sourcesTotal,
      sourcesOk,
      sourcesPartial,
      sourcesFailed,
      sourcesLocal,
      sourcesSpec,
      failedSources,
      partialSources,
    },
  };
}

/** Map a shipping-SLO metric key to the required core sample / collector check. */
export function metricCollectorHealthy(metricKey, report) {
  const sampled = report?.sampled ?? {};
  const stageSources = report?.stageTimings?.sources ?? {};
  if (metricKey.startsWith('ci_walltime.')) {
    return (sampled.ciRuns ?? 0) > 0;
  }
  if (
    metricKey.startsWith('merge_queue.') ||
    metricKey.startsWith('lead_time.') ||
    metricKey === 'throughput.merges_per_day' ||
    metricKey === 'throughput.growth_flat'
  ) {
    return (sampled.mergedPrs ?? 0) > 0;
  }
  if (metricKey.startsWith('remediation.')) {
    return (sampled.ciRuns ?? 0) > 0 || (sampled.mergedPrs ?? 0) > 0;
  }
  if (
    metricKey === 'production_lag.merged_to_verified.p95' ||
    metricKey === 'throughput.verified_per_day'
  ) {
    const controllerFailed = stageSources['github-controller']?.ok === false;
    const hasVerifications =
      (sampled.productionVerifications ?? 0) > 0 ||
      (sampled.productionControllerRuns ?? 0) > 0;
    return !controllerFailed && (hasVerifications || sampled.mergedPrs > 0);
  }
  return true;
}

/**
 * Evaluate whether a shipping-SLO report/snapshot is fresh and backed by a
 * trustworthy collector before allowing it to file Linear regressions or turn
 * scoreboards red.
 */
export function evaluateSnapshotTrust(
  report,
  { nowMs = Date.now(), maxAgeMs = SLO_FRESHNESS_MAX_AGE_MS } = {}
) {
  const generatedAt = report?.generatedAt ?? report?.at ?? null;
  const parsedAt = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  if (!Number.isFinite(parsedAt)) {
    return {
      trustworthy: false,
      fresh: false,
      ageMs: null,
      reason: 'missing_timestamp',
    };
  }
  const ageMs = Math.max(0, nowMs - parsedAt);
  if (ageMs > maxAgeMs) {
    return {
      trustworthy: false,
      fresh: false,
      ageMs,
      reason: 'stale_snapshot',
    };
  }
  const sampled = report?.sampled;
  if (sampled && (sampled.ciRuns ?? 0) + (sampled.mergedPrs ?? 0) === 0) {
    return {
      trustworthy: false,
      fresh: true,
      ageMs,
      reason: 'empty_collection',
    };
  }
  const collection = report?.collection;
  if (collection?.coreOk === false || collection?.status === 'failed') {
    return {
      trustworthy: false,
      fresh: true,
      ageMs,
      reason: 'collector_failed',
    };
  }
  return {
    trustworthy: true,
    fresh: true,
    ageMs,
    reason: null,
  };
}

/** Drop regressions that must not file intake or paint scoreboards red. */
export function filterTrustworthyRegressions(
  report,
  { nowMs = Date.now() } = {}
) {
  const trust = evaluateSnapshotTrust(report, { nowMs });
  const regressions = report?.evaluation?.regressions ?? [];
  if (!trust.trustworthy) {
    return { trust, regressions: [], suppressed: regressions };
  }
  const kept = [];
  const suppressed = [];
  for (const row of regressions) {
    if (metricCollectorHealthy(row.key, report)) kept.push(row);
    else suppressed.push(row);
  }
  return { trust, regressions: kept, suppressed };
}

/** Apply trust gating to evaluation + gist snapshot before publish. */
export function finalizeShippingSloMeasurement({
  evaluation,
  gistSlo,
  stageTimings,
  generatedAt,
  sampled,
  nowMs,
}) {
  const collection = buildCollectionReceipt(
    { generatedAt, sampled },
    stageTimings
  );
  const trustFilter = filterTrustworthyRegressions(
    { generatedAt, sampled, collection, stageTimings, evaluation },
    { nowMs }
  );
  evaluation.regressions = trustFilter.regressions;
  evaluation.suppressedRegressions = trustFilter.suppressed;
  evaluation.measurementTrust = trustFilter.trust;
  gistSlo.collection = collection;
  gistSlo.measurementTrust = trustFilter.trust;
  if (stageTimings && gistSlo.stages && !trustFilter.trust.trustworthy) {
    gistSlo.stages = { ...gistSlo.stages, regressions: [] };
  }
  return { evaluation, gistSlo, collection };
}

export function buildCollectionReceipt(report, stageTimings) {
  const coreSampled = report?.sampled ?? {};
  const coreOk = (coreSampled.ciRuns ?? 0) + (coreSampled.mergedPrs ?? 0) > 0;
  const stageCollection = stageTimings?.collection ?? null;
  const status = !coreOk
    ? 'failed'
    : stageCollection?.status === 'failed'
      ? 'partial'
      : (stageCollection?.status ?? (stageTimings ? 'complete' : 'core-only'));
  return {
    status,
    coreOk,
    coreCollectedAt: report?.generatedAt ?? null,
    stageCollectedAt: stageTimings?.generatedAt ?? null,
    ...(stageCollection ?? {}),
  };
}
