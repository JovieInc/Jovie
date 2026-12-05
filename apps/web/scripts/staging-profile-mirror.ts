#!/usr/bin/env tsx
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { readProfilePublished } from '@/lib/profile/publication-read';
import {
  ARTIST_NATURAL_KEYS,
  buildUpsertSql,
  CHILD_TABLES,
  columnValues,
  type ForeignKey,
  type MirrorRow,
  type MirrorSnapshot,
  type MirrorTable,
  mergeRows,
  OWNER_TABLES,
  PARENT_TABLES,
  quoteIdent,
  ROOT_TABLE,
  remapReferences,
  resolveReferences,
  rowKey,
  SCRUBBED_COLUMNS,
  STAGING_PROFILE_MIRROR_HANDLES,
  STAGING_PROFILE_MIRROR_SCHEMA,
  scrubRow,
  snapshotCounts,
  valueKey,
} from '@/lib/synthetic/staging-profile-mirror';
import { assertStagingReleaseFixtureDatabase } from '@/lib/synthetic/staging-release-fixture';

/**
 * Nightly staging profile mirror (see lib/synthetic/staging-profile-mirror).
 *
 *   export --out FILE   reads production (SELECTs only) into FILE
 *   import --in FILE    writes FILE into the isolated staging branch
 *
 * Each step runs with exactly one DATABASE_URL. The snapshot file stays in
 * the runner's temp directory; only row counts are printed.
 */

/** The one database call the mirror makes; neon's `sql.query` fits it. */
export interface MirrorSql {
  query(text: string, params?: unknown[]): Promise<unknown>;
}
type Sql = MirrorSql;

function connect(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  return neon(url, { fetchOptions: { signal: AbortSignal.timeout(60_000) } });
}

async function query<T>(sql: Sql, text: string, params: unknown[] = []) {
  return (await sql.query(text, params)) as T[];
}

async function readForeignKeys(sql: Sql): Promise<ForeignKey[]> {
  const rows = await query<{
    child: string;
    col: string;
    not_null: boolean;
    parent: string;
    parent_col: string;
  }>(
    sql,
    `select cl.relname as child, a.attname as col, a.attnotnull as not_null,
            pcl.relname as parent, pa.attname as parent_col
       from pg_constraint c
       join pg_class cl on cl.oid = c.conrelid
       join pg_namespace n on n.oid = cl.relnamespace
       join pg_class pcl on pcl.oid = c.confrelid
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
      where c.contype = 'f' and n.nspname = 'public' and cardinality(c.conkey) = 1`
  );
  return rows.map(row => ({
    table: row.child,
    column: row.col,
    notNull: row.not_null === true,
    parentTable: row.parent,
    parentColumn: row.parent_col,
  }));
}

async function readPrimaryKey(sql: Sql, table: string): Promise<string[]> {
  const rows = await query<{ attname: string }>(
    sql,
    `select a.attname
       from pg_index i
       join pg_class c on c.oid = i.indrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
      where i.indisprimary and n.nspname = 'public' and c.relname = $1
      order by array_position(i.indkey, a.attnum)`,
    [table]
  );
  return rows.map(row => row.attname);
}

async function selectRows(
  sql: Sql,
  table: string,
  column: string,
  values: readonly string[]
): Promise<MirrorRow[]> {
  if (values.length === 0) return [];
  const rows = await query<{ j: string }>(
    sql,
    `select row_to_json(t)::text as j from ${quoteIdent(table)} t where t.${quoteIdent(column)}::text = any($1::text[])`,
    [values]
  );
  return rows.map(row => JSON.parse(row.j) as MirrorRow);
}

/** Reads the allowlisted profiles and everything they need (SELECTs only). */
export async function collectSnapshot(sql: Sql) {
  const foreignKeys = await readForeignKeys(sql);
  const primaryKeys = new Map<string, string[]>();
  const pkFor = async (table: string) => {
    let pk = primaryKeys.get(table);
    if (!pk) {
      pk = await readPrimaryKey(sql, table);
      primaryKeys.set(table, pk);
    }
    return pk;
  };

  let tables: Record<string, MirrorTable> = {};
  const handles = [...STAGING_PROFILE_MIRROR_HANDLES];
  const roots = await selectRows(
    sql,
    ROOT_TABLE,
    'username_normalized',
    handles
  );
  mergeRows(tables, ROOT_TABLE, await pkFor(ROOT_TABLE), roots);
  const found = new Set(roots.map(row => String(row.username_normalized)));
  const missingHandles = handles.filter(handle => !found.has(handle));

  // Children of owned rows, to a fixpoint.
  for (let changed = true; changed; ) {
    changed = false;
    for (const table of CHILD_TABLES) {
      for (const fk of foreignKeys) {
        if (fk.table !== table || !OWNER_TABLES.has(fk.parentTable)) continue;
        const values = columnValues(
          tables[fk.parentTable]?.rows ?? [],
          fk.parentColumn
        );
        const rows = await selectRows(sql, table, fk.column, values);
        if (mergeRows(tables, table, await pkFor(table), rows) > 0) {
          changed = true;
        }
      }
    }
  }

  // Parents of copied rows (users, artists, providers), to a fixpoint.
  let cleared = 0;
  let dropped = 0;
  for (let pass = 0; pass < 20; pass += 1) {
    const result = resolveReferences(tables, foreignKeys, {
      fetchable: PARENT_TABLES,
    });
    tables = result.tables;
    cleared += result.cleared;
    dropped += result.dropped;
    let added = 0;
    for (const want of result.wanted) {
      const rows = await selectRows(sql, want.table, want.column, want.values);
      added += mergeRows(tables, want.table, await pkFor(want.table), rows);
    }
    if (added === 0 && result.wanted.length === 0) break;
    if (added === 0) {
      // Wanted parents that don't exist: resolve once more without fetching.
      const final = resolveReferences(tables, foreignKeys, {
        fetchable: new Set(),
      });
      tables = final.tables;
      cleared += final.cleared;
      dropped += final.dropped;
      break;
    }
  }

  for (const data of Object.values(tables)) {
    data.rows.splice(0, data.rows.length, ...data.rows.map(scrubRow));
  }

  const snapshot: MirrorSnapshot = {
    schema: STAGING_PROFILE_MIRROR_SCHEMA,
    observedAt: new Date().toISOString(),
    handles,
    missingHandles,
    tables,
  };
  return {
    snapshot,
    receipt: {
      mode: 'export',
      handles: handles.length,
      missingHandles,
      counts: snapshotCounts(tables),
      referencesCleared: cleared,
      rowsLeftOut: dropped,
    },
  };
}

async function insertableColumns(
  sql: Sql,
  table: string
): Promise<Set<string>> {
  const rows = await query<{ column_name: string }>(
    sql,
    `select column_name from information_schema.columns
      where table_schema = 'public' and table_name = $1
        and is_generated = 'NEVER'`,
    [table]
  );
  return new Set(rows.map(row => row.column_name));
}

/** Maps mirrored row ids onto staging rows that share a unique column value. */
async function matchStagingRows(
  sql: Sql,
  table: string,
  rows: readonly MirrorRow[],
  columns: readonly string[]
): Promise<Map<string, string>> {
  const mapping = new Map<string, string>();
  for (const column of columns) {
    const values = columnValues(rows, column);
    if (values.length === 0) continue;
    const matches = await query<{ id: string; v: string }>(
      sql,
      `select id::text as id, ${quoteIdent(column)}::text as v from ${quoteIdent(table)} where ${quoteIdent(column)}::text = any($1::text[])`,
      [values]
    );
    for (const row of rows) {
      const id = valueKey(row.id);
      const value = valueKey(row[column]);
      if (id === null || value === null || mapping.has(id)) continue;
      const match = matches.find(candidate => candidate.v === value);
      if (match && match.id !== id) mapping.set(id, match.id);
    }
  }
  return mapping;
}

function tableOrder(
  tables: Record<string, MirrorTable>,
  foreignKeys: readonly ForeignKey[]
): string[] {
  const names = Object.keys(tables);
  const order: string[] = [];
  const visiting = new Set<string>();
  const visit = (table: string) => {
    if (order.includes(table) || visiting.has(table)) return;
    visiting.add(table);
    for (const fk of foreignKeys) {
      if (
        fk.table === table &&
        fk.parentTable !== table &&
        tables[fk.parentTable]
      ) {
        visit(fk.parentTable);
      }
    }
    visiting.delete(table);
    order.push(table);
  };
  for (const name of names.sort()) visit(name);
  return order;
}

/** Writes a snapshot into staging and checks each public profile is served. */
export async function applySnapshot(
  sql: Sql,
  snapshot: MirrorSnapshot,
  readPublished: (handle: string) => Promise<boolean> = readProfilePublished
) {
  if (snapshot.schema !== STAGING_PROFILE_MIRROR_SCHEMA) {
    throw new Error('Unexpected snapshot schema.');
  }
  const foreignKeys = await readForeignKeys(sql);
  let tables = snapshot.tables;

  // A staging profile already holding a mirrored handle under another id is
  // staging's own (e.g. an auth QA account made on staging): it wins.
  const roots = tables[ROOT_TABLE]?.rows ?? [];
  const stagingProfiles = await query<{
    id: string;
    username_normalized: string;
  }>(
    sql,
    `select id::text, username_normalized from creator_profiles where username_normalized = any($1::text[])`,
    [columnValues(roots, 'username_normalized')]
  );
  const skippedHandles: string[] = [];
  const keepIds = new Set<string>();
  for (const row of roots) {
    const owner = stagingProfiles.find(
      profile => profile.username_normalized === row.username_normalized
    );
    if (owner && owner.id !== valueKey(row.id)) {
      skippedHandles.push(String(row.username_normalized));
    } else {
      keepIds.add(String(row.id));
    }
  }
  if (skippedHandles.length > 0) {
    tables = {
      ...tables,
      [ROOT_TABLE]: {
        primaryKey: tables[ROOT_TABLE]?.primaryKey ?? ['id'],
        rows: roots.filter(row => keepIds.has(String(row.id))),
      },
    };
    for (let pass = 0; pass < 20; pass += 1) {
      const result = resolveReferences(tables, foreignKeys, {
        fetchable: new Set(),
      });
      tables = result.tables;
      if (result.dropped === 0 && result.cleared === 0) break;
    }
  }

  // A production user whose email already belongs to another staging user
  // maps onto that staging user.
  const userRows = tables.users?.rows ?? [];
  const emails = columnValues(userRows, 'email').map(email =>
    email.toLowerCase()
  );
  const stagingUsers = await query<{ id: string; email: string }>(
    sql,
    `select id::text, lower(email) as email from users where lower(email) = any($1::text[])`,
    [emails]
  );
  const userMap = new Map<string, string>();
  for (const row of userRows) {
    const email = valueKey(row.email)?.toLowerCase();
    const staging = stagingUsers.find(user => user.email === email);
    if (staging && staging.id !== valueKey(row.id)) {
      userMap.set(String(row.id), staging.id);
    }
  }
  tables = remapReferences(tables, foreignKeys, 'users', 'id', userMap);

  // An artist staging already holds under a unique catalog id (Spotify,
  // Apple Music, MusicBrainz, Deezer) maps onto staging's row, so credits
  // point at it instead of colliding with it.
  const artistMap = await matchStagingRows(
    sql,
    'artists',
    tables.artists?.rows ?? [],
    ARTIST_NATURAL_KEYS
  );
  tables = remapReferences(tables, foreignKeys, 'artists', 'id', artistMap);

  const order = tableOrder(tables, foreignKeys);
  const pending = new Map<string, MirrorRow[]>(
    order.map(table => [table, [...(tables[table]?.rows ?? [])]])
  );
  const written: Record<string, number> = {};
  const columnsFor = new Map<string, Set<string>>();
  for (let pass = 0; pass < 6; pass += 1) {
    let progress = 0;
    for (const table of order) {
      const rows = pending.get(table) ?? [];
      if (rows.length === 0) continue;
      let allowed = columnsFor.get(table);
      if (!allowed) {
        allowed = await insertableColumns(sql, table);
        columnsFor.set(table, allowed);
      }
      const primaryKey = tables[table]?.primaryKey ?? ['id'];
      const columns = [
        ...new Set(rows.flatMap(row => Object.keys(row))),
      ].filter(
        // Scrubbed columns are never written, so a staging row keeps its
        // own sign-in and billing identifiers.
        column => allowed.has(column) && !SCRUBBED_COLUMNS.has(column)
      );
      const text = buildUpsertSql(table, columns, primaryKey);
      try {
        await sql.query(text, [JSON.stringify(rows)]);
        written[table] = (written[table] ?? 0) + rows.length;
        progress += rows.length;
        pending.set(table, []);
        continue;
      } catch {
        // Fall back to row by row so one bad row can't hold back the rest.
      }
      const left: MirrorRow[] = [];
      for (const row of rows) {
        try {
          await sql.query(text, [JSON.stringify([row])]);
          written[table] = (written[table] ?? 0) + 1;
          progress += 1;
        } catch {
          left.push(row);
        }
      }
      pending.set(table, left);
    }
    if (progress === 0) break;
  }

  const failed: Record<string, number> = {};
  const failedKeys = new Set<string>();
  for (const [table, rows] of pending) {
    if (rows.length === 0) continue;
    failed[table] = rows.length;
    if (table === ROOT_TABLE) {
      for (const row of rows) {
        failedKeys.add(rowKey(row, tables[table]?.primaryKey ?? ['id']));
      }
    }
  }

  const verified: Record<string, boolean> = {};
  for (const row of tables[ROOT_TABLE]?.rows ?? []) {
    const handle = String(row.username_normalized);
    verified[handle] = await readPublished(handle);
  }
  const expectedPublished = (tables[ROOT_TABLE]?.rows ?? [])
    .filter(row => row.is_public === true)
    .map(row => String(row.username_normalized));
  const notServed = expectedPublished.filter(handle => !verified[handle]);
  return {
    mode: 'import',
    skippedHandles,
    usersMapped: userMap.size,
    artistsMapped: artistMap.size,
    written,
    failed,
    rootRowsFailed: failedKeys.size,
    notServed,
    // Mirrored profiles must be written and served; other rows that staging
    // refuses (its own unique rows) are reported in `failed`.
    converged: notServed.length === 0 && failedKeys.size === 0,
  };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      in: { type: 'string' },
    },
  });
  const command = positionals[0];
  let receipt: Record<string, unknown>;
  if (command === 'export' && values.out) {
    if (process.env.JOVIE_ENV === 'staging') {
      throw new Error(
        'Export reads production; refusing a staging environment.'
      );
    }
    const result = await collectSnapshot(connect());
    writeFileSync(values.out, JSON.stringify(result.snapshot), {
      mode: 0o600,
    });
    receipt = result.receipt;
  } else if (command === 'import' && values.in) {
    assertStagingReleaseFixtureDatabase(process.env);
    const snapshot = JSON.parse(
      readFileSync(values.in, 'utf8')
    ) as MirrorSnapshot;
    receipt = await applySnapshot(connect(), snapshot);
  } else {
    throw new Error(
      'Usage: staging-profile-mirror (export --out FILE | import --in FILE)'
    );
  }
  process.stdout.write(
    `${JSON.stringify({ schema: `${STAGING_PROFILE_MIRROR_SCHEMA}-receipt`, observedAt: new Date().toISOString(), ...receipt }, null, 2)}\n`
  );
  if (receipt.mode === 'import' && receipt.converged !== true) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch(error => {
      process.stderr.write(
        `${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exit(1);
    });
}
