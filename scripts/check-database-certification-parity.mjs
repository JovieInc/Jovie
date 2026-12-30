// node scripts/check-database-certification-parity.mjs BEFORE.log AFTER.log
// Compare the two Database Certification job logs, including the independent
// zero-skip JUnit receipt from the workflow.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

function inventory(file) {
  const log = stripVTControlCharacters(readFileSync(file, 'utf8'));
  const rows = [
    ...log.matchAll(
      /✓ +(tests\/integration\/\S+\.test\.ts) \((\d+) tests?\) (\d+)ms/g
    ),
  ];
  const count = rows.reduce((sum, row) => sum + Number(row[2]), 0);
  assert(count > 0, file);
  assert.equal(new Set(rows.map(row => row[1])).size, rows.length);
  assert(
    log.includes(
      `Database certification executed ${count} tests with zero skips.`
    )
  );
  assert.match(log, new RegExp(`Test Files +${rows.length} passed`));
  console.log(
    file,
    rows.length,
    'files,',
    count,
    'tests,',
    log.match(/Duration +(\S+)/)?.[1]
  );
  return rows.map(([, name, n]) => [name, Number(n)]).sort();
}
const [before, after] = process.argv.slice(2);
assert.deepEqual(inventory(before), inventory(after));
