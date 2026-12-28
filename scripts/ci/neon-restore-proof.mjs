#!/usr/bin/env node
// Prove that production can be restored, without touching production.
//
// 1. Copy the production branch as it was a while ago into a new Neon branch.
// 2. Compare the copy with production over read-only connections.
// 3. Delete the copy, after proving by id, name, parent and age that it is ours.
//
// The log is public, so it holds table names, verdicts and timings only: no
// rows, no row counts, no connection details.
//
// Run: Actions > Neon Scheduled Branch Cleanup > restore_proof. Neon drops the
// copy after two hours if the delete never runs.

import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { evaluateBranchDeletion } from './neon-branch-guard.mjs';

const NEON_API = 'https://console.neon.tech/api/v2';
const SOURCE_BRANCH = 'main';
const MAX_CU = 1;
const TTL_MS = 2 * 60 * 60 * 1000;
/** Exact reads stop above this heap size, to keep the load on production small. */
export const EXACT_BYTES = 100 * 1024 * 1024;
export const WHOLE_ROW_BYTES = 20 * 1024 * 1024;

const run = promisify(execFile);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const quote = name => `"${name.replaceAll('"', '""')}"`;
const literal = value => `'${value.replaceAll("'", "''")}'`;

export function neonClient({ apiKey, projectId, request = fetch }) {
  /** @param {string} path @param {{ method?: string, body?: object }} [options] */
  return async (path, { method = 'GET', body } = {}) => {
    const response = await request(`${NEON_API}/projects/${projectId}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(`Neon ${method} ${path} answered ${response.status}`);
    return response.json();
  };
}

/** Is this record, read fresh from Neon, the copy that this run made? */
export function isOurCopy(branch, { id, name, parentId, startedAt }) {
  return (
    evaluateBranchDeletion(branch).deletable &&
    branch.id === id &&
    branch.name === name &&
    branch.parent_id === parentId &&
    branch.id !== parentId &&
    Date.parse(branch.created_at) >= startedAt - 60_000
  );
}

/** One read-only session. A statement that fails or times out is skipped. */
export async function readOnlyQuery(uri, sql) {
  const url = new URL(uri);
  const { stdout } = await run(
    'psql',
    [
      '--no-psqlrc',
      '--quiet',
      '--tuples-only',
      '--no-align',
      '-F',
      '\t',
      '-c',
      'SET default_transaction_read_only = on',
      '-c',
      "SET statement_timeout = '20s'",
      '-c',
      "SET timezone = 'UTC'",
      ...sql.flatMap(text => ['-c', text]),
    ],
    {
      env: {
        PATH: process.env.PATH,
        PGHOST: url.hostname,
        PGUSER: decodeURIComponent(url.username),
        PGPASSWORD: decodeURIComponent(url.password),
        PGDATABASE: url.pathname.slice(1),
        PGSSLMODE: 'require',
        PGCONNECT_TIMEOUT: '30',
      },
      maxBuffer: 32 * 1024 * 1024,
    }
  ).catch(error => {
    // psql exits non-zero when any statement failed; keep what did answer.
    if (typeof error.stdout === 'string' && error.stdout) return error;
    throw new Error('The database did not answer');
  });
  return stdout
    .split('\n')
    .filter(Boolean)
    .map(line => line.split('\t'));
}

export const SCHEMA_SQL = `
  SELECT 'schema', md5(string_agg(line, E'\\n' ORDER BY line)) FROM (
    SELECT 'c' || table_schema || table_name || column_name || data_type || is_nullable || coalesce(column_default, '') AS line
      FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    UNION ALL SELECT 'i' || indexdef FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
    UNION ALL SELECT 'k' || conrelid::regclass || conname || pg_get_constraintdef(oid) FROM pg_constraint
      WHERE connamespace::regnamespace::text NOT IN ('pg_catalog', 'information_schema')
  ) AS lines`;

export const TABLES_SQL = `
  SELECT 'table', n.nspname, c.relname, pg_relation_size(c.oid), pg_total_relation_size(c.oid),
    bool_or(a.attname = 'id'),
    bool_or(a.attname = 'created_at' AND a.atttypid IN ('timestamp'::regtype, 'timestamptz'::regtype))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  GROUP BY 1, 2, 3, 4, 5 ORDER BY 2, 3`;

export function parseTables(rows) {
  return rows
    .filter(row => row[0] === 'table')
    .map(([, schema, name, heap, total, id, created]) => ({
      key: `${schema}.${name}`,
      from: `${quote(schema)}.${quote(name)}`,
      heap: Number(heap),
      total: Number(total),
      id: id === 't',
      created: created === 't',
    }));
}

/** The same statements for both sides, sized by the live table. */
export function contentSql(tables, restoredTo) {
  const at = literal(restoredTo);
  return tables
    .filter(table => table.heap <= EXACT_BYTES)
    .flatMap(({ key, from, total, id, created }) => {
      const sum = value =>
        `count(*), coalesce(sum(hashtextextended(${value}, 0)::numeric), 0)`;
      const statements = [
        `SELECT 'any', ${literal(key)}, EXISTS (SELECT 1 FROM ${from})`,
      ];
      if (total <= WHOLE_ROW_BYTES)
        statements.push(
          `SELECT 'rows', ${literal(key)}, ${sum('t::text')} FROM ${from} AS t`
        );
      if (id && created) {
        statements.push(
          `SELECT 'ids', ${literal(key)}, ${sum('id::text')} FROM ${from} WHERE created_at <= ${at}`
        );
        statements.push(
          `SELECT 'newest', ${literal(key)}, extract(epoch FROM max(created_at)) FROM ${from}`
        );
      }
      return statements;
    });
}

const index = rows =>
  new Map(
    rows.map(([kind, key, ...rest]) => [`${kind}:${key}`, rest.join(':')])
  );

export function compare({ live, copy, tables, copyTables, restoredTo }) {
  const a = index(live);
  const b = index(copy);
  const copied = new Set(copyTables.map(table => table.key));
  const result = {
    tables: tables.length,
    schemaSame: a.get('schema:x') === b.get('schema:x'),
    missing: tables.filter(t => !copied.has(t.key)).map(t => t.key),
    lost: [],
    identical: [],
    identicalWithData: 0,
    changedSince: [],
    sampledBySize: [],
    unread: [],
    newestLagMinutes: null,
    fromTheFuture: [],
  };
  const restored = Date.parse(restoredTo) / 1000;
  let newest = 0;
  for (const { key, heap } of tables) {
    if (heap > EXACT_BYTES) {
      result.sampledBySize.push(key);
      continue;
    }
    const seen = Number(b.get(`newest:${key}`) || 0);
    newest = Math.max(newest, seen <= restored + 60 ? seen : 0);
    if (seen > restored + 60) result.fromTheFuture.push(key);
    if (a.get(`any:${key}`) === 't' && b.get(`any:${key}`) === 'f')
      result.lost.push(key);
    const kind =
      a.has(`rows:${key}`) && a.get(`rows:${key}`) === b.get(`rows:${key}`)
        ? 'rows'
        : 'ids';
    if (!a.has(`${kind}:${key}`) || !b.has(`${kind}:${key}`)) {
      (a.has(`rows:${key}`) && b.has(`rows:${key}`)
        ? result.changedSince
        : result.unread
      ).push(key);
    } else if (a.get(`${kind}:${key}`) === b.get(`${kind}:${key}`)) {
      result.identical.push(key);
      if (a.get(`any:${key}`) === 't') result.identicalWithData += 1;
    } else result.changedSince.push(key);
  }
  if (newest) result.newestLagMinutes = Math.round((restored - newest) / 60);
  return result;
}

export function verdict(result) {
  const problems = [];
  if (!result.tables) problems.push('production listed no tables');
  if (!result.schemaSame) problems.push('the structure differs');
  if (result.missing.length)
    problems.push(`missing tables: ${result.missing.join(', ')}`);
  if (result.fromTheFuture.length)
    problems.push(
      `newer than the restore point: ${result.fromTheFuture.join(', ')}`
    );
  if (result.identical.length < result.tables / 2)
    problems.push('fewer than half of the tables match');
  if (result.newestLagMinutes === null || result.newestLagMinutes > 24 * 60)
    problems.push(
      'the copy holds nothing from the day before the restore point'
    );
  return problems;
}

export async function proveRestore({
  neon,
  query = readOnlyQuery,
  runId,
  minutesBack = 60,
  now = Date.now,
  wait = sleep,
  log = console.log,
  mask = value => console.log(`::add-mask::${value}`),
}) {
  const startedAt = now();
  const { project } = await neon('');
  const window = project.history_retention_seconds;
  log(
    `Neon keeps ${Math.round((window / 3600) * 10) / 10} hours of history for this project.`
  );
  if (window < minutesBack * 60)
    throw new Error('The restore point is outside that history');

  const { branches } = await neon('/branches');
  const source = branches.find(branch => branch.name === SOURCE_BRANCH);
  if (!source?.default) throw new Error('The production branch was not found');

  const restoredTo = new Date(startedAt - minutesBack * 60_000).toISOString();
  const name = `restore-proof-${runId}-1`;
  if (branches.some(branch => branch.name === name))
    throw new Error('A copy with this name exists already');

  const created = await neon('/branches', {
    method: 'POST',
    body: {
      branch: {
        name,
        parent_id: source.id,
        parent_timestamp: restoredTo,
        expires_at: new Date(startedAt + TTL_MS).toISOString(),
      },
      endpoints: [
        {
          type: 'read_write',
          autoscaling_limit_min_cu: 0.25,
          autoscaling_limit_max_cu: MAX_CU,
        },
      ],
    },
  });
  const ours = { id: created.branch.id, name, parentId: source.id, startedAt };
  log(`Copy ${name} made from ${SOURCE_BRANCH} as of ${restoredTo}.`);

  try {
    const uri = async branchId => {
      const answer = await neon(
        `/connection_uri?branch_id=${branchId}&database_name=neondb&role_name=neondb_owner&pooled=false`
      );
      const parsed = new URL(answer.uri);
      mask(answer.uri);
      mask(parsed.password);
      mask(parsed.hostname);
      return answer.uri;
    };
    const copyUri = await uri(ours.id);
    const liveUri = await uri(source.id);

    let ready = false;
    for (let attempt = 0; attempt < 30 && !ready; attempt += 1) {
      ready = await query(copyUri, ['SELECT 1']).then(
        rows => rows.length === 1,
        () => false
      );
      if (!ready) await wait(2000);
    }
    if (!ready) throw new Error('The copy never answered');
    const readySeconds = Math.round((now() - startedAt) / 1000);

    const [liveShape, copyShape] = await Promise.all(
      [liveUri, copyUri].map(target => query(target, [SCHEMA_SQL, TABLES_SQL]))
    );
    const shape = rows =>
      rows
        .filter(row => row[0] === 'schema')
        .map(row => ['schema', 'x', row[1]]);
    const tables = parseTables(liveShape);
    const sql = contentSql(tables, restoredTo);
    const [live, copy] = await Promise.all([
      query(liveUri, sql),
      query(copyUri, sql),
    ]);
    const result = compare({
      live: [...shape(liveShape), ...live],
      copy: [...shape(copyShape), ...copy],
      tables,
      copyTables: parseTables(copyShape),
      restoredTo,
    });
    const problems = verdict(result);
    log(`The copy answered its first query after ${readySeconds} seconds.`);
    log(
      `Tables in production: ${result.tables}. Structure identical: ${result.schemaSame}.`
    );
    log(
      `Matching: ${result.identical.length}, of which ${result.identicalWithData} hold data. Changed in production since: ${result.changedSince.length}${result.changedSince.length ? ` (${result.changedSince.join(', ')})` : ''}.`
    );
    log(
      `Present, too large to read in full: ${result.sampledBySize.length}. Not readable: ${result.unread.length}${result.unread.length ? ` (${result.unread.join(', ')})` : ''}.`
    );
    if (result.lost.length)
      log(
        `Empty in the copy, filled in production since: ${result.lost.join(', ')}.`
      );
    log(
      `Newest record in the copy is ${result.newestLagMinutes} minutes older than the restore point.`
    );
    log(
      problems.length
        ? `RESTORE NOT PROVEN: ${problems.join('; ')}`
        : 'RESTORE PROVEN'
    );
    return { problems, result, readySeconds };
  } finally {
    // Read it back from Neon and check it again right before the delete.
    const record = (await neon(`/branches/${ours.id}`))?.branch;
    if (!record) log('The copy is already gone.');
    else if (!isOurCopy(record, ours))
      log('The copy could not be confirmed as ours, so it was left to expire.');
    else {
      await neon(`/branches/${ours.id}`, { method: 'DELETE' });
      let gone = false;
      for (let attempt = 0; attempt < 30 && !gone; attempt += 1) {
        gone = (await neon(`/branches/${ours.id}`)) === null;
        if (!gone) await wait(2000);
      }
      const after = (await neon('/branches')).branches;
      log(
        `Copy deleted: ${gone}. Production branch still there: ${after.some(branch => branch.id === source.id && branch.default)}.`
      );
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { NEON_API_KEY, NEON_PROJECT_ID, GITHUB_RUN_ID } = process.env;
  if (!NEON_API_KEY || !NEON_PROJECT_ID || !GITHUB_RUN_ID)
    throw new Error('Run this from its workflow');
  const { problems } = await proveRestore({
    neon: neonClient({ apiKey: NEON_API_KEY, projectId: NEON_PROJECT_ID }),
    runId: GITHUB_RUN_ID,
  });
  if (problems.length) process.exitCode = 1;
}
