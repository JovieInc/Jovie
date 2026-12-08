import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function readOptionalMetricsSnapshot(repoRoot, file) {
  try {
    return JSON.parse(
      readFileSync(resolve(repoRoot, 'docs/metrics', file), 'utf8')
    );
  } catch {
    return null;
  }
}

/** Persist core shipping SLO gist before optional stage enrichment can time out. */
export function writeCoreShippingSloCheckpoint({
  raw,
  baseline,
  buildReport,
  stageManifest,
  repoRoot,
  lanesView,
  latestPath,
  formatBiomeJson,
  writeFileSync,
}) {
  const read = file => readOptionalMetricsSnapshot(repoRoot, file);
  const coreReport = buildReport({ ...raw, stages: undefined }, baseline, {
    stageManifest,
    ciCapacity: read('ci-capacity-latest.json'),
    mergeQueueSpeed: read('merge-queue-speed-latest.json'),
    lanesView,
    previousCiGateTiming:
      read('shipping-slo-latest.json')?.ciGateTiming ?? null,
  });
  writeFileSync(latestPath, formatBiomeJson(coreReport.gistSlo));
}
