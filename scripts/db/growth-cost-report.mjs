#!/usr/bin/env node
// Run from any directory: node scripts/db/growth-cost-report.mjs
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ACTIVE_STATUSES,
  loadLoops,
  validateLoops,
} from '../lib/growth-registry.mjs';

export function growthCostReportSql(registry) {
  const errors = validateLoops(registry);
  if (errors.length) throw new Error(errors.join('\n'));

  // validateLoops enforces kebab-case IDs and a fixed status vocabulary before
  // either value is included in SQL.
  const loops = registry.entries.map(
    loop => `('${loop.id}', ${ACTIVE_STATUSES.includes(loop.status)})`
  );
  const loopRows = loops.length
    ? `VALUES ${loops.join(', ')}`
    : 'SELECT NULL::text, false WHERE false';

  return `
    WITH loops (channel_id, active) AS (${loopRows}),
    window_end AS (
      SELECT (now() AT TIME ZONE 'UTC')::date AS day
    ),
    costs AS (
      SELECT channel_id, count(*) AS cost_rows,
             sum(amount_cents) AS total_cents,
             sum(amount_cents) FILTER (WHERE kind = 'ai_compute') AS ai_compute_cents
      FROM growth_costs, window_end
      WHERE tenant = 'jovie'
        AND occurred_at >= ((day - 90)::timestamp AT TIME ZONE 'UTC')
        AND occurred_at < (day::timestamp AT TIME ZONE 'UTC')
      GROUP BY channel_id
    ),
    outcomes AS (
      SELECT coalesce(loops.channel_id, 'unattributed') AS channel_id,
             sum(signups) AS signups, sum(activated) AS activated, sum(paid) AS paid
      FROM growth_outcomes
      LEFT JOIN loops ON loops.channel_id = growth_outcomes.campaign
      CROSS JOIN window_end
      WHERE tenant = 'jovie'
        AND growth_outcomes.day >= window_end.day - 90
        AND growth_outcomes.day < window_end.day
      GROUP BY 1
    ),
    channels AS (
      SELECT channel_id FROM loops WHERE active
      UNION SELECT channel_id FROM costs
      UNION SELECT channel_id FROM outcomes
      UNION SELECT 'unattributed'
    )
    SELECT channel_id,
           coalesce(cost_rows, 0) AS cost_rows,
           coalesce(total_cents, 0) AS total_cents,
           coalesce(ai_compute_cents, 0) AS ai_compute_cents,
           coalesce(signups, 0) AS signups,
           coalesce(activated, 0) AS activated,
           coalesce(paid, 0) AS paid
    FROM channels
    LEFT JOIN costs USING (channel_id)
    LEFT JOIN outcomes USING (channel_id)
    ORDER BY channel_id
  `;
}

if (
  process.argv[1] &&
  import.meta.url === new URL(process.argv[1], 'file:').href
) {
  const registry = loadLoops(fileURLToPath(new URL('../../', import.meta.url)));
  const query = growthCostReportSql(registry);
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./prod-read.mjs', import.meta.url)), query.trim()],
    { stdio: 'inherit' }
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
