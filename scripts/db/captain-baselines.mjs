import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { upsertLinearIssueByTitleFingerprint } from '../lib/linear-issue-intake.mjs';
import { buildPsqlArgs, READ_ONLY_PGOPTIONS } from './prod-read.mjs';

const captains = ['links', 'profiles', 'library', 'presence'];
const unsafeName =
  /(?:^|_)(?:ids?|uuid|emails?|handles?|username|phone|name)(?:_|$)/;

function requireSafe(condition) {
  if (!condition) throw new Error('Invalid captain baseline');
}

export function projections(sql) {
  const text = sql.replace(/'(?:''|[^'])*'/g, "''").trim();
  requireSafe(
    /^select\s/i.test(text) &&
      !/['"$;\\]|--|\/\*/.test(text.replaceAll("''", ''))
  );
  let flat = '';
  let depth = 0;
  for (const char of text) {
    if (char === ')') depth--;
    requireSafe(depth >= 0);
    if (!depth) flat += char;
    if (char === '(') depth++;
  }
  requireSafe(!depth && !/\b(?:union|except|intersect|over)\b/i.test(flat));
  const columns = flat
    .slice(6)
    .split(/\s+from\s+/i)[0]
    .split(',');
  const names = columns.map(column => {
    const match =
      /^(?:(?:count|sum|avg)\s*\(\)|percentile_(?:cont|disc)\s*\(\)\s+within\s+group\s*\(\))(?:\s+filter\s*\(\))?\s+as\s+([a-z][a-z0-9_]{0,47})$/i.exec(
        column.trim()
      );
    requireSafe(
      match && match[1] === match[1].toLowerCase() && !unsafeName.test(match[1])
    );
    return match[1];
  });
  requireSafe(new Set(names).size === names.length);
  return names;
}

export function snapshot(results, timestamp = new Date().toISOString()) {
  requireSafe(
    typeof timestamp === 'string' &&
      new Date(timestamp).toISOString() === timestamp
  );
  const output = { timestamp };
  for (const { captain, sql, row } of results) {
    const names = projections(sql);
    requireSafe(
      captains.includes(captain) &&
        row &&
        Object.getPrototypeOf(row) === Object.prototype &&
        Object.keys(row).length === names.length
    );
    for (const name of names) {
      const key = `${captain}.${name}`;
      const value = row[name];
      requireSafe(Object.hasOwn(row, name) && !Object.hasOwn(output, key));
      requireSafe(
        value === null ||
          (Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER)
      );
      output[key] = value;
    }
  }
  requireSafe(Object.keys(output).length > 1);
  return output;
}

export function query(sql) {
  const { DATABASE_URL, PATH } = process.env;
  requireSafe(DATABASE_URL);
  const args = buildPsqlArgs(
    DATABASE_URL,
    `SELECT row_to_json(metrics) FROM (${sql}) AS metrics`
  );
  const result = execFileSync('psql', ['-qAt', ...args], {
    env: {
      PATH,
      PGOPTIONS: `${READ_ONLY_PGOPTIONS} -c statement_timeout=30000`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 16384,
    timeout: 40000,
  });
  return JSON.parse(result);
}

export function collect(root, read = query) {
  const results = [];
  for (const captain of captains) {
    const file = resolve(root, `scripts/db/captain-baselines/${captain}.sql`);
    if (!existsSync(file)) continue;
    const sql = readFileSync(file, 'utf8').trim().replace(/;$/, '');
    projections(sql);
    results.push({ captain, sql, row: read(sql) });
  }
  const prefix = resolve(root, 'docs/metrics/captain-baselines');
  if (!results.length && !existsSync(`${prefix}-latest.json`)) return;
  const data = snapshot(results);
  writeFileSync(`${prefix}-latest.json`, `${JSON.stringify(data, null, 2)}\n`);
  appendFileSync(`${prefix}-ledger.ndjson`, `${JSON.stringify(data)}\n`);
}

export async function alertFleet(upsert = upsertLinearIssueByTitleFingerprint) {
  const fingerprint = 'fleet-captain-baselines';
  const result = await upsert({
    fingerprint,
    title: `[Fleet] Repair count-only snapshots [${fingerprint}]`,
    description: `Owner: Fleet. Counts are stale or unknown. Inspect the [failed run](https://github.com/jovieinc/jovie/actions/runs/${process.env.GITHUB_RUN_ID}). Never attach database output.\n\n## Definition of done\nA trusted main run passes the output guard and publishes the aggregate snapshot through a protected PR.`,
    priority: 2,
    reopenTerminal: true,
    preserveOpenState: true,
  });
  requireSafe(result.ok);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'alert') await alertFleet();
    else collect(process.cwd());
  } catch {
    process.stderr.write(
      'Captain baseline operation failed. Output suppressed.\n'
    );
    process.exitCode = 1;
  }
}
