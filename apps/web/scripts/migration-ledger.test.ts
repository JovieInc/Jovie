// @vitest-environment node
/**
 * Runs the locked Drizzle migrator on an in-process Postgres, so every plan is
 * checked against what Drizzle really applies.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildReceipt,
  describeReceipt,
  type HashedMigration,
  type LedgerRow,
  type LockedSession,
  planMigrations,
  readLedger,
  runVerifiedMigration,
} from './migration-ledger';
import {
  hashMigrationSql,
  readJournalWithHashes,
} from './verify-db-migrations';

const UNKNOWN_HASH = 'e876ae2f8992'.padEnd(64, '0');

const migrations = [0, 1, 2, 3].map(idx => ({
  idx,
  tag: `000${idx}_t${idx}`,
  when: (idx + 1) * 1000,
  sql: `CREATE TABLE t${idx} (id int);`,
}));
const journal: HashedMigration[] = migrations.map(({ sql, ...entry }) => ({
  ...entry,
  hash: hashMigrationSql(sql),
}));

let pg: PGlite;
let folder: string;

beforeAll(async () => {
  pg = await PGlite.create();
  folder = mkdtempSync(path.join(tmpdir(), 'migration-ledger-'));
  mkdirSync(path.join(folder, 'meta'));
  for (const { tag, sql } of migrations) {
    writeFileSync(path.join(folder, `${tag}.sql`), sql);
  }
  writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: migrations.map(({ idx, tag, when }) => ({
        idx,
        tag,
        when,
        version: '7',
        breakpoints: true,
      })),
    })
  );
});

beforeEach(async () => {
  await pg.exec(
    'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;'
  );
});

afterAll(async () => {
  await pg.close();
  rmSync(folder, { recursive: true, force: true });
});

async function seed(rows: { hash: string; createdAt: number | null }[]) {
  await pg.exec(
    'CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)'
  );
  for (const row of rows) {
    await pg.query(
      'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
      [row.hash, row.createdAt]
    );
  }
}

const recorded = (...indexes: number[]) =>
  indexes.map(idx => ({
    hash: journal[idx].hash,
    createdAt: journal[idx].when,
  }));

const runDrizzle = () =>
  migrate(drizzle(pg), {
    migrationsFolder: folder,
    migrationsSchema: 'drizzle',
    migrationsTable: '__drizzle_migrations',
  });

async function tables(): Promise<string[]> {
  const { rows } = await pg.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1"
  );
  return rows.map(row => row.tablename);
}

const openSession = async (): Promise<LockedSession> => ({
  client: { query: text => pg.query(text) },
  close: async () => undefined,
});

const run = (
  overrides: Partial<Parameters<typeof runVerifiedMigration>[0]> = {}
) =>
  runVerifiedMigration({
    journal,
    openSession,
    applyMigrations: runDrizzle,
    ...overrides,
  });

describe('planMigrations', () => {
  it.each([
    ['an empty database', null],
    ['a fully recorded ledger', recorded(0, 1, 2, 3)],
    ['one missing newest migration', recorded(0, 1, 2)],
    ['an old count gap', recorded(0, 2, 3)],
    ['an old gap and one pending migration', recorded(0, 2)],
    [
      'an unknown row above the journal',
      [...recorded(0, 1, 2), { hash: UNKNOWN_HASH, createdAt: 9000 }],
    ],
  ])('names exactly what Drizzle applies for %s', async (_name, rows) => {
    if (rows) await seed(rows);
    const plan = planMigrations(
      journal,
      await readLedger({ query: text => pg.query(text) })
    );

    await runDrizzle();

    expect(await tables()).toEqual(plan.pending.map(entry => `t${entry.idx}`));
  });

  it('expects a full replay when a ledger timestamp is null, as Drizzle does', async () => {
    await seed([
      { hash: UNKNOWN_HASH, createdAt: null },
      ...recorded(0, 1, 2, 3),
    ]);
    const { plan, outcome } = await run();

    expect(plan.pending).toHaveLength(4);
    expect(plan.replays).toHaveLength(4);
    expect(outcome).toBe('applied');
    expect(await tables()).toEqual(['t0', 't1', 't2', 't3']);
  });

  it('separates a gap in history from a newest migration Drizzle will skip', () => {
    const ledger = [
      ...recorded(0, 2),
      { hash: UNKNOWN_HASH, createdAt: 9000 },
    ].map((row, id) => ({ ...row, id }));
    const plan = planMigrations(journal, ledger);

    expect(plan.pending).toEqual([]);
    expect(plan.historicalGaps).toEqual([
      { tag: '0001_t1', when: 2000, reason: 'no-row' },
    ]);
    expect(plan.skippedNewest).toEqual(['0003_t3']);
  });

  it('explains the 183 of 184 certification ledger without calling 0204 pending', () => {
    const history = readJournalWithHashes().slice(0, 184);
    const missing = ['0003_', '0004_', '0005_'];
    const known = history.filter(
      entry => !missing.some(prefix => entry.tag.startsWith(prefix))
    );
    const ledger: LedgerRow[] = [
      ...known.map(entry => ({ hash: entry.hash, createdAt: entry.when })),
      { hash: known[0].hash, createdAt: known[0].when },
      { hash: UNKNOWN_HASH, createdAt: 1774310400002 },
    ].map((row, id) => ({ ...row, id }));

    const plan = planMigrations(history, ledger);

    expect(ledger).toHaveLength(183);
    expect(history.slice(ledger.length).map(entry => entry.tag)).toEqual([
      '0204_referral_commission_reversals',
    ]);
    expect(plan.pending).toEqual([]);
    expect(plan.skippedNewest).toEqual([]);
    expect(
      plan.historicalGaps.map(gap => [gap.tag.slice(0, 4), gap.reason])
    ).toEqual([
      ['0003', 'no-row'],
      ['0004', 'different-hash'],
      ['0005', 'no-row'],
    ]);
    expect(plan.unknownRows.map(row => row.hash)).toEqual([UNKNOWN_HASH]);
    expect(plan.duplicateRows).toBe(1);
  });
});

describe('runVerifiedMigration', () => {
  it('reports applied with the exact row it added', async () => {
    await seed(recorded(0, 1, 2));
    const result = await run();

    expect(result.outcome).toBe('applied');
    expect(result.before).toHaveLength(3);
    expect(result.after?.map(row => row.hash)).toEqual(
      journal.map(entry => entry.hash)
    );
  });

  it('reports no-op, not success, when a count gap hides nothing pending', async () => {
    await seed(recorded(0, 2, 3));
    const result = await run();

    expect(result.outcome).toBe('no-op');
    expect(result.after).toEqual(result.before);
    expect(result.plan.historicalGaps.map(gap => gap.tag)).toEqual(['0001_t1']);
  });

  it('leaves unknown rows and gaps in the ledger untouched', async () => {
    await seed([
      ...recorded(0),
      { hash: UNKNOWN_HASH, createdAt: 2000 },
      ...recorded(2),
    ]);
    const result = await run();

    expect(result.outcome).toBe('applied');
    expect(result.plan.pending.map(entry => entry.tag)).toEqual(['0003_t3']);
    expect(result.plan.historicalGaps).toEqual([
      { tag: '0001_t1', when: 2000, reason: 'different-hash' },
    ]);
    expect(result.after?.map(row => row.hash)).toContain(UNKNOWN_HASH);
    expect(result.after).toHaveLength(4);
  });

  it('reconciles a connection lost after commit from a new connection', async () => {
    await seed(recorded(0, 1, 2));
    const closes: (boolean | undefined)[] = [];
    const result = await run({
      openSession: async () => ({
        ...(await openSession()),
        close: async options => {
          closes.push(options?.discard);
        },
      }),
      applyMigrations: async () => {
        await runDrizzle();
        throw new Error('Connection terminated unexpectedly');
      },
    });

    expect(result).toMatchObject({ outcome: 'applied', reconciled: true });
    expect(closes).toEqual([true, undefined]);
  });

  it('says uncertain when the ledger is unreachable after commit, and the retry finds the commit', async () => {
    await seed(recorded(0, 1, 2));
    let opened = 0;
    const lost = await run({
      openSession: async () => {
        opened += 1;
        if (opened > 1) throw new Error('fetch failed');
        return openSession();
      },
      applyMigrations: async () => {
        await runDrizzle();
        throw new Error('Connection terminated unexpectedly');
      },
    });
    const retry = await run();

    expect(lost).toMatchObject({ outcome: 'uncertain', after: null });
    expect(retry.outcome).toBe('no-op');
    expect(retry.before.at(-1)?.hash).toBe(journal[3].hash);
    expect(await tables()).toEqual(['t3']);
  });

  it('reports failed only when the ledger is proven unchanged', async () => {
    await seed(recorded(0, 1, 2));
    await pg.exec('CREATE TABLE t3 (id int)');
    const result = await run();

    expect(result.outcome).toBe('failed');
    expect(result.after).toEqual(result.before);
  });

  it('plans after winning the lock, so a concurrent runner is a no-op here', async () => {
    await seed(recorded(0, 1, 2));
    const result = await run({
      openSession: async () => {
        await runDrizzle();
        return openSession();
      },
    });

    expect(result.outcome).toBe('no-op');
    expect(result.plan.pending).toEqual([]);
    expect(await tables()).toEqual(['t3']);
  });

  it('says uncertain when the ledger changed in a way nobody planned', async () => {
    await seed(recorded(0, 1, 2, 3));
    const result = await run({
      applyMigrations: () => seedRow(UNKNOWN_HASH, 9000),
    });

    expect(result.outcome).toBe('uncertain');
  });
});

async function seedRow(hash: string, createdAt: number) {
  await pg.query(
    'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
    [hash, createdAt]
  );
}

describe('buildReceipt', () => {
  it('keeps the connection string and error text out of the evidence', async () => {
    await seed(recorded(0, 1, 2));
    const secret = 'postgres://owner:hunter2@db.example/prod'; // trufflehog:ignore
    const result = await run({
      applyMigrations: async () => {
        await runDrizzle();
        throw new Error(`lost ${secret}`);
      },
    });
    const receipt = buildReceipt({
      phase: 'migrate',
      revision: 'abc',
      journal,
      before: result.before,
      plan: result.plan,
      result,
    });
    const published = JSON.stringify(receipt) + describeReceipt(receipt).join();

    expect(receipt).toMatchObject({
      outcome: 'applied',
      added: ['0003_t3'],
      before: { rows: 3 },
      after: { rows: 4, latest: { tag: '0003_t3' } },
    });
    expect(published).not.toContain('hunter2');
    expect(published).not.toContain('db.example');
  });
});
