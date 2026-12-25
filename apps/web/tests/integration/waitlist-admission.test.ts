import { PGlite } from '@electric-sql/pglite';
import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';
import { users } from '@/lib/db/schema/auth';
import { hasNoEntry } from '@/lib/waitlist/admission-detector';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));

const original = drizzleSql`not exists (
  select 1 from waitlist_entries w
  where w.id = users.waitlist_entry_id
     or (w.canonical = true and (
       w.email_normalized = lower(trim(users.email))
       or lower(trim(w.email)) = lower(trim(users.email))
     ))
)`;

it('preserves missing admissions across ID, canonical email and legacy matches', async () => {
  const pg = new PGlite();
  try {
    const db = drizzle(pg);
    // The detector has no ORDER BY. Compare in ID order, retaining nullable inputs.
    const missing = (condition: SQL) =>
      db
        .select({
          id: users.id,
          email: users.email,
          entry: users.waitlistEntryId,
          status: users.userStatus,
        })
        .from(users)
        .where(condition)
        .orderBy(users.id);
    await pg.exec(`
      create table users (id int primary key, email text, waitlist_entry_id int, user_status text default 'waitlist_pending');
      create table waitlist_entries (id int primary key, email text, email_normalized text, canonical boolean);
    `);
    expect(await missing(hasNoEntry)).toStrictEqual(await missing(original));
    await pg.exec(`
      insert into waitlist_entries values
        (1,'ignored','ignored',false),
        (2,'different','normalized',true),
        (3,' Legacy ','different',true),
        (4,'both','both',true);
      insert into users(id,email,waitlist_entry_id) values
        (1,null,1),(2,' Normalized ',null),(3,'legacy',99),(4,'both',4),
        (5,'ignored',null),(6,null,null),(7,'missing',99);
    `);
    const rows = await missing(hasNoEntry);
    expect(rows).toStrictEqual(await missing(original));
    expect(rows.map(row => row.id)).toEqual([5, 6, 7]);
    await pg.exec(`
      insert into users(id,email) select n,case when n%100=0 then n::text else 'both' end
      from generate_series(8,100007) n;
    `);
    expect(await missing(hasNoEntry)).toStrictEqual(await missing(original));
    await pg.exec(`
      insert into waitlist_entries select n,n::text,n::text,true from generate_series(5,20004) n;
      analyze users;
      analyze waitlist_entries;
    `);
    const query = missing(hasNoEntry).toSQL();
    const result = await pg.query<{
      'QUERY PLAN': { Plan: Record<string, number | string> }[];
    }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.sql}`, query.params);
    const plan = result.rows[0]['QUERY PLAN'][0].Plan;
    expect(
      Number(plan['Shared Hit Blocks']) + Number(plan['Shared Read Blocks'])
    ).toBeLessThan(3000);
    expect(JSON.stringify(plan)).not.toContain('Nested Loop');
  } finally {
    await pg.close();
  }
}, 30000);
