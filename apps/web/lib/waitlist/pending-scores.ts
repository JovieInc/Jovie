import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';

/** Scores of waitlisted entrants, best first, capped at `limit` rows. */
export async function listPendingScoresDesc(
  tx: DbOrTransaction,
  limit: number,
  afterDays: number
): Promise<number[]> {
  if (limit <= 0) return [];
  const result = await tx.execute(drizzleSql`
    SELECT CASE WHEN (qualification_inputs -> 'admissionScore' ->> 'score') ~ '^[0-9]+(\\.[0-9]+)?$'
                THEN (qualification_inputs -> 'admissionScore' ->> 'score')::numeric END AS score
    FROM waitlist_entries
    WHERE canonical = true
      AND status = 'waitlisted'
      -- The same filter the ranked drain uses, so entrants it would not admit
      -- today cannot crowd out someone who can be admitted now.
      AND spotify_url IS NOT NULL
      AND waitlisted_at <= now() - make_interval(days => ${afterDays}::int)
      AND (qualification_inputs -> 'admissionScore' ->> 'score') ~ '^[0-9]+(\\.[0-9]+)?$'
    ORDER BY score DESC
    LIMIT ${limit}
  `);
  const rows = Array.isArray(result)
    ? result
    : ((result as { rows?: unknown[] } | null | undefined)?.rows ?? []);
  return (rows as { score: string | number }[])
    .map(row => Number(row.score))
    .filter(Number.isFinite);
}
