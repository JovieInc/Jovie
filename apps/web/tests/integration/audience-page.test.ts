import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  __testing,
  type DbSessionTx,
} from '@/app/app/(shell)/dashboard/audience/audience-data';
import { encodeCursor } from '@/lib/db/queries/audience-cursor';

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('@/lib/auth/session', () => ({ withDbSessionTx: vi.fn() }));
vi.mock('@/lib/db', () => ({ doesColumnExist: vi.fn() }));

// Like insights-revenue, use an isolated single-user server. Never connect to DATABASE_URL.
const tx = drizzle(async () => {
  throw new Error('Compile only');
}) as unknown as DbSessionTx;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uuid(10);
const small = uuid(1);
const empty = uuid(2);
const large = uuid(3);
const sorts = {
  lastSeen: 'last_seen_at',
  visits: 'visits',
  intent: 'intent_level',
  type: 'type',
  engagement: 'engagement_score',
  createdAt: 'first_seen_at',
} as const;
let dir: string;
let bin: string;

function run(sql: string) {
  const result = spawnSync(
    join(bin, 'postgres'),
    ['--single', '-D', join(dir, 'data'), '-j', 'postgres'],
    { input: sql, encoding: 'utf8', timeout: 30_000 }
  );
  if (
    result.error ||
    result.status !== 0 ||
    /\b(?:ERROR|FATAL):/.test(result.stderr)
  ) {
    throw new Error(result.error?.message ?? result.stderr);
  }
}

beforeAll(() => {
  bin =
    process.env.JOVIE_TEST_PG_BIN ??
    execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
  dir = mkdtempSync(join(tmpdir(), 'audience-page-'));
  execFileSync(
    join(bin, 'initdb'),
    ['-D', join(dir, 'data'), '--no-locale', '--encoding=UTF8', '--no-sync'],
    { stdio: 'pipe' }
  );
  run(`
    create table users(id uuid primary key);
    create table creator_profiles(id uuid primary key, user_id uuid);
    create table audience_members(
      id uuid primary key, creator_profile_id uuid, type text, display_name text, visits int,
      engagement_score int, intent_level text, geo_city text, geo_country text, device_type text,
      latest_actions jsonb, referrer_history jsonb, utm_params jsonb, email text, phone text,
      spotify_connected boolean, purchase_count int, tags jsonb, first_seen_at timestamp,
      last_seen_at timestamp, has_active_alerts boolean, active_alert_channels jsonb, last_alert_confirmed_at timestamp);
    create table tip_audience(profile_id uuid, email text, tip_amount_total_cents int, tip_count int, unique(profile_id,email));
    create table click_events(creator_profile_id uuid, audience_member_id uuid, link_type text, is_bot boolean, metadata jsonb);
    insert into users values ('${owner}');
    insert into creator_profiles values ('${small}','${owner}'), ('${empty}','${owner}'), ('${large}','${owner}');
    insert into audience_members(id, creator_profile_id, type, visits, engagement_score, intent_level,
      email, first_seen_at, last_seen_at, has_active_alerts, active_alert_channels, latest_actions)
    select ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
      case when i <= 32 then '${small}' else '${large}' end::uuid,
      case when i%2=0 then 'anonymous' else 'email' end, i%7, i%5,
      case when i%3=0 then 'high' else 'low' end,
      case when i%2=1 then i || '@example.invalid' end, timestamp '2020-01-01' + (i%4)*interval '1 day',
      now() - (i/2)*interval '3 hours', i%5=0, '[]', '[{"label":"visit"}]'
    from generate_series(1,200032) i;
    insert into tip_audience values ('${small}','1@example.invalid',800,2), ('${large}','1@example.invalid',999,3);
    insert into click_events values
      ('${small}','${uuid(1)}','listen',false,null), ('${small}','${uuid(1)}','listen',true,null),
      ('${small}','${uuid(1)}','tip',false,'{"tipAmountCents":"250"}'),
      ('${small}','${uuid(1)}','tip',false,'{"tipAmountCents":""}'),
      ('${small}','${uuid(1)}','tip',true,null), ('${large}','${uuid(1)}','listen',false,null);
    insert into click_events select creator_profile_id,id,'listen',false,null
      from audience_members cross join generate_series(1,2) where creator_profile_id='${large}';
    create index on click_events(audience_member_id);
    create index on click_events(creator_profile_id);
    create index on audience_members(creator_profile_id,last_seen_at);
    create index on audience_members(creator_profile_id,type,last_seen_at);
    analyze;
    create function explain_plan(q text) returns json language plpgsql as $$
      declare result json;
      begin
        execute 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || q into result;
        return result->0->'Plan';
      end $$;
  `);
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

type Options = Parameters<typeof __testing.buildMemberQuery>[4];
interface Case extends Partial<Options> {
  profile?: string;
  user?: string;
  sort?: keyof typeof sorts;
  direction?: 'asc' | 'desc';
  pageSize?: number;
  cursor?: string;
  predicate?: string;
}

function queries({
  profile = small,
  user = owner,
  sort = 'lastSeen',
  direction = 'desc',
  pageSize = 10,
  cursor,
  predicate = 'true',
  ...options
}: Case) {
  const compiled = __testing
    .buildMemberQuery(
      tx,
      user,
      profile,
      { sort, direction, pageSize, page: 1, cursor },
      {
        includeDetails: false,
        memberId: undefined,
        viewFilter: 'all',
        columns: {
          hasActiveAlerts: true,
          activeAlertChannels: true,
          lastAlertConfirmedAt: true,
        },
        ...options,
      }
    )
    .toSQL();
  const current = compiled.sql.replace(
    /\$(\d+)\b/g,
    (_, i: string) =>
      `'${String(compiled.params[Number(i) - 1]).replaceAll("'", "''")}'`
  );
  // Frozen pre-change projection and profile-wide GROUP BY. Keep the oracle
  // independent of the production predicates, sort mapping and join order.
  const old = `select m.id,m.type,m.display_name,m.visits,m.engagement_score,m.intent_level,
    m.geo_city,m.geo_country,m.device_type,
    ${options.includeDetails ? 'm.latest_actions,m.referrer_history' : 'array[]::jsonb[] as latest_actions,array[]::jsonb[] as referrer_history'},
    m.utm_params,m.email,m.phone,m.spotify_connected,m.purchase_count,
    coalesce(t.tip_amount_total_cents,0) as tip_amount_total_cents,coalesce(t.tip_count,0) as tip_count,
    coalesce(c.listens,0) as ltv_streaming_clicks,coalesce(c.tips,0) as ltv_tip_click_value_cents,
    0 as ltv_merch_sales_cents,0 as ltv_ticket_sales_cents,
    m.tags,m.first_seen_at,m.last_seen_at,m.has_active_alerts,m.active_alert_channels,m.last_alert_confirmed_at
    from audience_members m join creator_profiles p on p.id=m.creator_profile_id join users u on u.id=p.user_id
    left join tip_audience t on t.profile_id=m.creator_profile_id and t.email=m.email
    left join (select audience_member_id,count(*) filter(where link_type='listen' and not is_bot) listens,
      sum(case when link_type='tip' and not is_bot then coalesce(nullif(metadata->>'tipAmountCents','')::int,500) else 0 end) tips
      from click_events where creator_profile_id='${profile}' group by audience_member_id) c on c.audience_member_id=m.id
    where u.id='${user}' and m.creator_profile_id='${profile}' and (${predicate})
    order by m.${sorts[sort]} ${direction},m.id ${direction} limit ${pageSize + 1}`;
  return { old, current };
}

function read(query: string) {
  const path = join(dir, 'result.json');
  run(
    `copy (select (${query})::jsonb) to '${path}' with (format csv, quote E'\\x01', delimiter E'\\x02');`
  );
  return JSON.parse(readFileSync(path, 'utf8'));
}

function comparison(input: Case) {
  const { old, current } = queries(input);
  const rows = (sql: string) =>
    `(select coalesce(json_agg(q),'[]') from (${sql}) q)`;
  return `json_build_array(${rows(old)},${rows(current)})`;
}

it('preserves ordered rows, ties, nulls and the extra pagination row', () => {
  const cases: Case[] = [];
  for (const sort of Object.keys(sorts) as (keyof typeof sorts)[]) {
    for (const direction of ['asc', 'desc'] as const) {
      for (const pageSize of [1, 10, 100])
        cases.push({ sort, direction, pageSize });
    }
  }
  cases.push({ profile: empty });
  cases.push({ profile: large, sort: 'visits' });
  cases.push({ user: uuid(99) });
  cases.push({ viewFilter: 'anonymous', predicate: "m.type='anonymous'" });
  cases.push({ viewFilter: 'identified', predicate: "m.type<>'anonymous'" });
  cases.push({
    memberId: uuid(1),
    includeDetails: true,
    predicate: `m.id='${uuid(1)}'`,
  });
  cases.push({
    cursor: encodeCursor('3', uuid(10)),
    sort: 'visits',
    predicate: `(m.visits,m.id)<(3,'${uuid(10)}')`,
  });
  for (const [segment, predicate] of Object.entries({
    highIntent: "m.intent_level='high'",
    returning: 'm.visits>1',
    frequent: 'm.visits>=3',
    recent24h: "m.last_seen_at>now()-interval '24 hours'",
    alertsOn: 'm.has_active_alerts',
  }))
    cases.push({ segmentFilter: [segment], predicate });
  cases.push({
    segmentFilter: ['highIntent', 'alertsOn'],
    predicate: "m.intent_level='high' or m.has_active_alerts",
  });
  // Execute all cases in one snapshot, preserving array order and SQL nulls.
  const results = read(
    `select json_build_array(${cases.map(comparison).join(',')})`
  );
  for (const [index, input] of cases.entries()) {
    const [before, after] = results[index];
    expect(after, JSON.stringify(input)).toStrictEqual(before);
  }
});

it('bounds shared pages touched by hot audience queries independently of cache warmth', () => {
  // PostgreSQL 16, 200k members and 400k clicks. Visits still scans the
  // members for its top-N sort. Allow that cost plus planner/version variance.
  // Old -> page-first shared blocks: lastSeen 44 -> 71, visits 405213 -> 4061.
  for (const [sort, budget] of [
    ['lastSeen', 160],
    ['visits', 5500],
  ] as const) {
    const { current } = queries({ profile: large, sort });
    const plan = read(`select explain_plan($query$${current}$query$)`);
    const pages = plan['Shared Hit Blocks'] + plan['Shared Read Blocks'];
    expect(pages, sort).toBeLessThanOrEqual(budget);
  }
});
