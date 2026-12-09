/** Compact stage summary block for shipping-slo-latest and lanes gist. */

/** @param {ReturnType<import('./stage-events.mjs').computeStageTimings>} timings */
export function buildStageSummary(timings) {
  const stage7d = [];
  for (const [type, entity] of Object.entries(timings.entities))
    for (const [id, row] of Object.entries(entity.stages))
      if (row['7d']?.n && !row.terminal)
        stage7d.push({
          stage: `${type}:${id}`,
          p50: row['7d'].p50,
          p95: row['7d'].p95,
          n: row['7d'].n,
        });
  const endToEnd = {};
  for (const [type, entity] of Object.entries(timings.entities))
    for (const [pair, row] of Object.entries(entity.endToEnd))
      endToEnd[`${type}:${pair}`] = {
        p50: row['7d']?.p50 ?? null,
        p95: row['7d']?.p95 ?? null,
        n: row['7d']?.n ?? 0,
      };
  return {
    schema: 'jovie-stage-summary/v1',
    at: timings.generatedAt,
    coverage: timings.coverage,
    ...(timings.collection ? { collection: timings.collection } : {}),
    regressions: timings.regressions,
    slowestP95_7d: stage7d.sort((a, b) => b.p95 - a.p95).slice(0, 5),
    endToEnd7d: endToEnd,
  };
}
