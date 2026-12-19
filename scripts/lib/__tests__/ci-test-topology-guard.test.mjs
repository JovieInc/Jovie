import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { collectTopologyViolations } from '../../ci-test-topology-guard.mjs';
import { MAX_WEB_TYPECHECK_HEAP_MB } from '../ci-test-topology-budget.mjs';
import { WEB_TEST_TYPECHECK_HEAP_MB } from '../web-test-selectors.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');

test('web test typecheck heap stays within budget', () => {
  assert.ok(WEB_TEST_TYPECHECK_HEAP_MB <= MAX_WEB_TYPECHECK_HEAP_MB);
  const { errors } = collectTopologyViolations();
  assert.deepEqual(errors, []);
});

test('web test typecheck stays one native program instead of re-parsing shards', () => {
  const { errors } = collectTopologyViolations({ webTestTypecheckShards: 2 });
  assert.ok(
    errors.some(error => error.includes('WEB_TEST_TYPECHECK_SHARDS=2'))
  );
});

test('merge-group unit tests use RAM-aware Vitest workers', () => {
  const ci = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(
    ci,
    /budget=\$\(node scripts\/lib\/ci-vitest-heap\.mjs "\$\(nproc\)"\)/
  );
  assert.match(ci, /"--maxWorkers=\$workers"/);
});
