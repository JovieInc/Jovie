/**
 * Runs the preflight and migrator entry points against a scripted connection:
 * what they exit with, what they print, and when they hold the lock. The
 * ledger rules are proven on real Postgres in scripts/migration-ledger.test.ts.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  ledger: [] as { id: number; hash: string; created_at: string }[],
  events: [] as string[],
  connect: () => {},
  migrate: async () => {},
}));

vi.mock('@neondatabase/serverless', () => ({
  neonConfig: {},
  Pool: class {
    on() {}
    async connect() {
      db.connect();
      db.events.push('connect');
      return {
        on() {},
        release: () => db.events.push('disconnect'),
        query: async (text: string) => {
          if (text.includes('pg_try_advisory_lock')) {
            db.events.push('lock');
            return { rows: [{ locked: true }] };
          }
          if (text.includes('pg_advisory_unlock')) {
            db.events.push('unlock');
            return { rows: [{ unlocked: true }] };
          }
          if (text.includes('to_regclass'))
            return { rows: [{ present: true }] };
          if (text.includes('FROM drizzle.__drizzle_migrations')) {
            db.events.push('read');
            return { rows: [...db.ledger] };
          }
          return { rows: [] };
        },
      };
    }
    async end() {}
  },
}));
vi.mock('drizzle-orm/neon-serverless', () => ({ drizzle: () => ({}) }));
vi.mock('drizzle-orm/neon-serverless/migrator', () => ({
  migrate: () => {
    db.events.push('migrate');
    return db.migrate();
  },
}));

import { runMigrations } from '../../../scripts/drizzle-migrate';
import { runPreflight } from '../../../scripts/drizzle-migrate-preflight';
import { readJournalWithHashes } from '../../../scripts/verify-db-migrations';

const journal = readJournalWithHashes();
const rows = journal.map((entry, index) => ({
  id: index + 1,
  hash: entry.hash,
  created_at: String(entry.when),
}));
const newest = journal[journal.length - 1];

let dir: string;
let output: string[];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'migrate-outcome-'));
  output = [];
  db.ledger = [...rows];
  db.events = [];
  db.connect = () => {};
  db.migrate = async () => {};
  vi.stubEnv('DATABASE_URL', 'postgres://owner:hunter2@db.example/prod'); // trufflehog:ignore
  vi.stubEnv('GIT_BRANCH', 'main');
  vi.stubEnv('ALLOW_PROD_MIGRATIONS', 'true');
  vi.stubEnv('GITHUB_STEP_SUMMARY', path.join(dir, 'summary.md'));
  const capture = (...args: unknown[]) => {
    output.push(args.map(String).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  vi.spyOn(process, 'exit').mockImplementation(code => {
    throw new Error(`exit ${code}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const printed = () => output.join('\n');
const summary = () => readFileSync(path.join(dir, 'summary.md'), 'utf8');

describe('drizzle-migrate outcome', () => {
  it('applies the pending migration between two reads under one lock', async () => {
    db.ledger = rows.slice(0, -1);
    db.migrate = async () => {
      db.ledger = [...rows];
    };

    await runMigrations();

    expect(db.events).toEqual([
      'connect',
      'lock',
      'read',
      'migrate',
      'read',
      'unlock',
      'disconnect',
    ]);
    expect(printed()).toContain('Applied 1 migration(s)');
    expect(summary()).toContain('### Migration ledger: applied');
    expect(summary()).toContain(newest.tag);
  });

  it('exits 0 on a historical gap and says that nothing ran', async () => {
    db.ledger = rows.filter((_, index) => index !== 3);

    await runMigrations();

    expect(printed()).toContain('No migration ran: nothing was pending');
    expect(summary()).toContain(
      `Historical gaps, not pending: 1 (${journal[3].tag} [no-row])`
    );
  });

  it('warns when a later ledger row hides the newest migration', async () => {
    db.ledger = [
      ...rows.slice(0, -1),
      { ...rows.at(-1)!, hash: 'f'.repeat(64) },
    ];

    await runMigrations();

    expect(printed()).toContain('No migration ran, but the ledger is behind');
  });

  it('exits 1 and keeps the lock connection out of reuse when SQL fails', async () => {
    db.ledger = rows.slice(0, -1);
    db.migrate = async () => {
      throw Object.assign(new Error('relation already exists'), {
        code: '42701',
      });
    };

    await expect(runMigrations()).rejects.toThrow('exit 1');

    expect(db.events).toEqual([
      'connect',
      'lock',
      'read',
      'migrate',
      'disconnect',
      'connect',
      'lock',
      'read',
      'unlock',
      'disconnect',
    ]);
    expect(printed()).toContain('Migration failed and the ledger is unchanged');
    expect(printed()).toContain('migration-history drift');
  });

  it('exits 1 as uncertain, without the connection string, when the ledger is unreachable', async () => {
    db.ledger = rows.slice(0, -1);
    db.migrate = async () => {
      db.connect = () => {
        throw new Error('no route to database');
      };
      throw new Error('socket closed');
    };

    await expect(runMigrations()).rejects.toThrow('exit 1');

    expect(printed()).toContain('Migration result is uncertain');
    expect(summary()).toContain('### Migration ledger: uncertain');
    expect(printed() + summary()).not.toMatch(/hunter2|db\.example/);
  });

  it('exits 1 before migrating when it cannot connect', async () => {
    db.connect = () => {
      throw new Error('no route to database');
    };

    await expect(runMigrations()).rejects.toThrow('exit 1');

    expect(db.events).toEqual([]);
    expect(printed()).toContain('Failed before running migrations');
  });
});

describe('drizzle-migrate preflight', () => {
  it('reads the ledger under the lock and does not call an old gap pending', async () => {
    db.ledger = rows.filter((_, index) => index !== 3);

    await runPreflight();

    expect(db.events).toEqual([
      'connect',
      'lock',
      'read',
      'unlock',
      'disconnect',
    ]);
    expect(printed()).toContain('No pending migrations detected.');
    expect(printed()).not.toContain(`Pending migrations: 1 (${newest.tag})`);
    expect(summary()).toContain(journal[3].tag);
  });

  it('names a migration that is really pending', async () => {
    db.ledger = rows.slice(0, -1);

    await runPreflight();

    expect(printed()).toContain(`Pending migrations: 1 (${newest.tag})`);
  });
});
