// node scripts/check-unit-shard-parity.mjs BEFORE [AFTER]
// Each directory contains one Actions job log per web shard. With no AFTER,
// replay the complete recorded inventory through the current sequencer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { unmaskPath } from './refresh-unit-shard-durations.mjs';
import DurationShardSequencer from './vitest-duration-sequencer.mjs';

const root = path.resolve(import.meta.dirname, '..');
const known = execFileSync('git', ['ls-files'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
})
  .split('\n')
  .filter(f => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));

function inventory(dir) {
  const files = [];
  const shards = new Set();
  for (const name of readdirSync(dir)) {
    const log = stripVTControlCharacters(
      readFileSync(path.join(dir, name), 'utf8').replaceAll('\x1b[***m', '')
    );
    const shard = log.match(/Complete job name: Unit Tests \((\d+)\/14\)/);
    assert(shard && +shard[1] >= 1 && +shard[1] <= 14, name);
    assert(!shards.has(+shard[1]), name);
    shards.add(+shard[1]);
    // The first summary ends web tests. Ovie and quarantine are separate.
    // Actions occasionally masks the digit 1. Require agreement with both totals.
    const [web, summary] = log
      .replaceAll('(*** tests', '(11 tests')
      .replace(/[\d*]+(?= (?:tests?\b|passed|skipped))/g, token =>
        token.replaceAll('***', '1')
      )
      .split(/Test Files +/, 2);
    const rows = [];
    for (const [, project, file, count, skip] of web.matchAll(
      /[✓↓] +(\S+) +(\S+) \((\d+) tests?(?: \| (\d+) skipped)?\)/g
    )) {
      const resolved = unmaskPath(file, known);
      assert(resolved, file);
      rows.push({ project, file: resolved, tests: +count - Number(skip ?? 0) });
    }
    assert.equal(rows.length, Number(summary?.match(/\((\d+)\)/)?.[1]), name);
    assert.equal(
      total(rows),
      Number(summary?.match(/Tests +(\d+) passed/)?.[1]),
      name
    );
    files.push(...rows);
  }
  assert.equal(shards.size, 14);
  assert.equal(
    new Set(files.map(f => JSON.stringify([f.project, f.file]))).size,
    files.length
  );
  return files;
}
function total(rows) {
  return rows.reduce((sum, row) => sum + row.tests, 0);
}
async function replay(rows) {
  const specs = rows.map(row => ({
    moduleId: path.join(root, row.file),
    project: { name: row.project },
    row,
  }));
  const result = [];
  for (let index = 1; index <= 14; index++) {
    const seq = new DurationShardSequencer({
      config: { root, shard: { index, count: 14 } },
    });
    for (const spec of await seq.shard(specs)) result.push(spec.row);
  }
  return result;
}
export async function checkParity(before, after) {
  const original = inventory(before);
  const next = after ? inventory(after) : await replay(original);
  const manifest = rows => rows.map(row => JSON.stringify(row)).sort();
  assert.deepEqual(manifest(next), manifest(original));
  return { files: original.length, executed: total(original) };
}
if (import.meta.main)
  console.log(
    process.argv[3] ? 'Observed' : 'Replay',
    await checkParity(...process.argv.slice(2))
  );
