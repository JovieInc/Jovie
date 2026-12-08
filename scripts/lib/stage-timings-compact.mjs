const packWindow = (w, terminal) => [
  w?.n ?? 0,
  w?.p50 ?? null,
  w?.p95 ?? null,
  ...(terminal ? [w?.failed ?? null, w?.failRate ?? null] : []),
];
const packRegression = r =>
  r
    ? [
        Boolean(r.regressed),
        r.ratio === null ? null : Math.round(r.ratio * 100) / 100,
        r.recentP95,
        r.baselineP95,
        r.recentN,
        r.baselineN,
      ]
    : null;

export function compactStageTimings(timings) {
  const packRows = rows => {
    const out = {};
    for (const [id, { source: _source, ...row }] of Object.entries(rows)) {
      for (const w of timings.windows)
        row[w] = packWindow(row[w], row.terminal);
      out[id] = { ...row, regression: packRegression(row.regression) };
    }
    return out;
  };
  const entities = {};
  for (const [type, entity] of Object.entries(timings.entities))
    entities[type] = {
      stages: packRows(entity.stages),
      endToEnd: packRows(entity.endToEnd),
    };
  return {
    ...timings,
    schema: 'jovie-stage-timings-compact/v1',
    windowFormat: ['n', 'p50', 'p95'],
    terminalWindowFormat: ['n', 'p50', 'p95', 'failed', 'failRate'],
    regressionFormat:
      'regressed ratio recentP95 baselineP95 recentN baselineN'.split(' '),
    entities,
  };
}
