/**
 * Real-Postgres harness (PGlite with every production migration) for the
 * refund-ordering race tests: merch orders, tips and referral commissions.
 *
 * `insertRow` fills every NOT NULL column without a default with a typed
 * placeholder so a test names only the columns its race depends on. Foreign
 * keys and triggers are switched off for the session (replica role): these
 * tests exercise the app's conditional writes, not the referential graph.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';

export type RaceDb = ReturnType<typeof drizzle>;

export async function createMigratedPglite(): Promise<{
  readonly client: PGlite;
  readonly db: RaceDb;
}> {
  const client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const entry of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${entry.tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  await client.exec('SET session_replication_role = replica');
  return { client, db: drizzle(client) };
}

interface ColumnInfo {
  readonly column_name: string;
  readonly data_type: string;
  readonly udt_name: string;
  readonly is_nullable: string;
  readonly column_default: string | null;
}

async function placeholder(
  client: PGlite,
  column: ColumnInfo
): Promise<unknown> {
  if (column.data_type === 'USER-DEFINED') {
    const { rows } = await client.query<{ enumlabel: string }>(
      `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = $1 ORDER BY e.enumsortorder LIMIT 1`,
      [column.udt_name]
    );
    return rows[0]?.enumlabel ?? null;
  }
  if (column.data_type === 'ARRAY') return '{}';
  switch (column.udt_name) {
    case 'uuid':
      return crypto.randomUUID();
    case 'jsonb':
    case 'json':
      return '{}';
    case 'bool':
      return false;
    case 'int2':
    case 'int4':
    case 'int8':
    case 'numeric':
    case 'float4':
    case 'float8':
      return 0;
    case 'timestamp':
    case 'timestamptz':
    case 'date':
      return new Date().toISOString();
    default:
      return `x-${crypto.randomUUID()}`;
  }
}

/** Insert one row, filling required columns the test does not name. */
export async function insertRow(
  client: PGlite,
  table: string,
  values: Record<string, unknown>
): Promise<void> {
  const { rows: columns } = await client.query<ColumnInfo>(
    `SELECT column_name, data_type, udt_name, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  );
  if (columns.length === 0) throw new Error(`unknown table ${table}`);
  const row: Record<string, unknown> = { ...values };
  for (const column of columns) {
    if (column.column_name in row) continue;
    if (column.is_nullable === 'YES' || column.column_default !== null) {
      continue;
    }
    row[column.column_name] = await placeholder(client, column);
  }
  const names = Object.keys(row);
  const types = new Map(columns.map(c => [c.column_name, c.udt_name]));
  const params = names.map(name => {
    const value = row[name];
    return value !== null &&
      typeof value === 'object' &&
      !(value instanceof Date)
      ? JSON.stringify(value)
      : value;
  });
  await client.query(
    `INSERT INTO "${table}" (${names.map(n => `"${n}"`).join(', ')})
     VALUES (${names.map((n, i) => castPlaceholder(i + 1, types.get(n))).join(', ')})`,
    params
  );
}

/** A positional parameter with its column type cast, e.g. $1::"uuid". */
function castPlaceholder(position: number, type: string | undefined): string {
  return ['$', String(position), '::', JSON.stringify(type ?? 'text')].join('');
}
