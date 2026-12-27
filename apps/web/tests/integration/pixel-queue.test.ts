import { PGlite } from '@electric-sql/pglite';
import { sql as drizzleSql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';
import { pixelEvents } from '@/lib/db/schema/pixels';
import artifact from '../../drizzle/online-indexes/202612250600_pixel_events_pending.json';

vi.mock('@/lib/db', () => ({
  get db() {
    return db;
  },
}));
vi.mock('@/lib/entitlements/creator-plan', () => ({}));
vi.mock('server-only', () => ({}));

import { fetchPendingEvents } from '@/lib/tracking/forwarding';

const pg = new PGlite();
let lastQuery = '';
let params: unknown[] = [];
const db = drizzle(pg, {
  logger: {
    logQuery(query, values) {
      lastQuery = query;
      params = values;
    },
  },
});

const oldPending = () =>
  db
    .select()
    .from(pixelEvents)
    .where(drizzleSql`
  forward_at <= now() and (forwarding_status = '{}'::jsonb
    or forwarding_status @> '{"facebook":{"status":"failed"}}'
    or forwarding_status @> '{"google":{"status":"failed"}}'
    or forwarding_status @> '{"tiktok":{"status":"failed"}}'
    or forwarding_status @> '{"jovie_facebook":{"status":"failed"}}'
    or forwarding_status @> '{"jovie_google":{"status":"failed"}}'
    or forwarding_status @> '{"jovie_tiktok":{"status":"failed"}}')
`);

it('preserves the complete pending set and takes the oldest 100 with bounded reads', async () => {
  try {
    await pg.exec(`create table pixel_events (
      id uuid default gen_random_uuid(), profile_id uuid, session_id text,
      acquisition_id uuid, user_id uuid, event_type text, event_data jsonb,
      consent_given boolean, client_ip text, ip_hash text, user_agent text,
      forwarding_status jsonb, retry_count int, forward_at timestamp, created_at timestamp
    )`);
    await pg.exec(
      artifact.expectedDefinition.replace(
        'CREATE INDEX ',
        'CREATE INDEX CONCURRENTLY '
      )
    );
    const catalog = await pg.query(
      "select pg_get_indexdef('idx_pixel_events_pending'::regclass) as definition"
    );
    expect(catalog.rows).toEqual([{ definition: artifact.expectedDefinition }]);
    expect(await fetchPendingEvents(100)).toStrictEqual(await oldPending());
    await pg.exec(`
      insert into pixel_events(forward_at, forwarding_status)
      select now() - n * interval '1 second', case
        when n > 210 then '{"facebook":{"status":"sent"}}'::jsonb
        when n % 7 = 0 then '{}'::jsonb
        else jsonb_build_object((array['facebook','google','tiktok','jovie_facebook','jovie_google','jovie_tiktok'])[n % 7], '{"status":"failed"}'::jsonb)
      end from generate_series(1,100000) n;
      insert into pixel_events(forward_at,forwarding_status) values
        (now(), null), (now(), '{"other":{"status":"failed"}}'), (now()+interval '1 day','{}');
      analyze pixel_events;
    `);
    const expected = await oldPending();
    expected.sort((a, b) => a.forwardAt.getTime() - b.forwardAt.getTime());
    expect(expected).toHaveLength(210);
    expect(await fetchPendingEvents(100004)).toStrictEqual(expected);
    expect(await fetchPendingEvents(100)).toStrictEqual(expected.slice(0, 100));
    const result = await pg.query<{
      'QUERY PLAN': { Plan: Record<string, number> }[];
    }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${lastQuery}`, params);
    const plan = result.rows[0]['QUERY PLAN'][0].Plan;
    expect(plan['Shared Hit Blocks'] + plan['Shared Read Blocks']).toBeLessThan(
      150
    );
  } finally {
    await pg.close();
  }
}, 30000);
