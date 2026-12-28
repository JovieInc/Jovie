import 'server-only';

import { sql as drizzleSql, getTableColumns } from 'drizzle-orm';
import { leads } from '@/lib/db/schema/leads';

export function releasePriority() {
  return drizzleSql<number | null>`(${leads.releaseCount} * CASE
    WHEN ${leads.latestReleaseDate} >= CURRENT_TIMESTAMP - INTERVAL '12 months'
    THEN 1.25 ELSE 1 END)::real`;
}

export function releaseOnlyLead() {
  return {
    ...getTableColumns(leads),
    spotifyPopularity: drizzleSql<number | null>`NULL::integer`,
    spotifyFollowers: drizzleSql<number | null>`NULL::integer`,
    priorityScore: releasePriority(),
  };
}
