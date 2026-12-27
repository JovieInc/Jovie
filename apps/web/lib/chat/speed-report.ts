// At least one observation in the slowest 5%.
const MIN_TURNS = 20;
const metrics = [
  'first_word_ms',
  'finished_ms',
  'layout_shift',
  'longest_frame_ms',
] as const;

export function formatSpeed(rows: readonly Record<string, unknown>[]) {
  return ['web', 'mac'].flatMap(surface =>
    metrics.map(metric => {
      const row = rows.find(r => r.surface === surface && r.metric === metric);
      const turns = Number(row?.turns ?? 0);
      const enough = turns >= MIN_TURNS;
      return {
        surface,
        metric,
        turns,
        p50: enough ? row?.p50 : '—',
        p95: enough ? row?.p95 : '—',
        status: enough ? '' : `Too few turns to judge (need ${MIN_TURNS})`,
      };
    })
  );
}
