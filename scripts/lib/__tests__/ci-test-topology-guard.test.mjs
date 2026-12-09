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

test('merge-group unit tests use RAM-aware Vitest workers', () => {
  const ci = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(
    ci,
    /VITEST_MAX_WORKERS="\$\(node scripts\/ci-vitest-max-workers\.mjs\)"/
  );
  assert.match(ci, /"--maxWorkers=\$\{VITEST_MAX_WORKERS\}"/);
});
