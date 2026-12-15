import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  assertHeavyTypecheckSchedule,
  HEAVY_TYPECHECK_ID_PREFIX,
  isHeavyTypecheckId,
  MAX_HEAVY_TYPECHECK_CONCURRENCY,
  resolvePreflightPhaseConcurrency,
} from './preflight-typecheck-budget.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

test('heavy typecheck ids match web projects only', () => {
  assert.ok(isHeavyTypecheckId(`${HEAVY_TYPECHECK_ID_PREFIX}web`));
  assert.ok(isHeavyTypecheckId(`${HEAVY_TYPECHECK_ID_PREFIX}web-tests`));
  assert.ok(!isHeavyTypecheckId(`${HEAVY_TYPECHECK_ID_PREFIX}scripts`));
  assert.ok(!isHeavyTypecheckId('lint:biome'));
});

test('phase 2 serializes when heavy typechecks are queued', () => {
  assert.equal(resolvePreflightPhaseConcurrency(1, [{ id: 'tsc:web' }], 3), 3);
  assert.equal(
    resolvePreflightPhaseConcurrency(2, [{ id: 'tsc:web' }, { id: 'lint' }], 3),
    MAX_HEAVY_TYPECHECK_CONCURRENCY
  );
  assert.equal(resolvePreflightPhaseConcurrency(2, [{ id: 'lint' }], 3), 3);
});

test('preflight-changed wires phase concurrency helper', () => {
  const src = readFileSync(
    resolve(ROOT, 'scripts/preflight-changed.mjs'),
    'utf8'
  );
  assert.match(src, /resolvePreflightPhaseConcurrency\(\s*\n?\s*phase,/s);
  assert.doesNotMatch(
    src,
    /Promise\.all\(Array\.from\(\{ length: CONCURRENCY \}, worker\)\)/
  );
});

test('sequential heavy schedule stays within budget', () => {
  assertHeavyTypecheckSchedule([
    { id: 'tsc:web', startMs: 0, durationMs: 100 },
    { id: 'tsc:web-tests', startMs: 100, durationMs: 100 },
  ]);
});

test('overlapping heavy schedules are rejected', () => {
  assert.throws(() =>
    assertHeavyTypecheckSchedule([
      { id: 'tsc:web', startMs: 0, durationMs: 200 },
      { id: 'tsc:web-stories', startMs: 50, durationMs: 100 },
    ])
  );
});
