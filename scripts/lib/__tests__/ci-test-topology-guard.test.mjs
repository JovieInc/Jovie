import assert from 'node:assert/strict';
import test from 'node:test';
import { collectTopologyViolations } from '../../ci-test-topology-guard.mjs';
import { MAX_WEB_TYPECHECK_HEAP_MB } from '../ci-test-topology-budget.mjs';
import { WEB_TEST_TYPECHECK_HEAP_MB } from '../web-test-selectors.mjs';

test('web test typecheck heap stays within budget', () => {
  assert.ok(WEB_TEST_TYPECHECK_HEAP_MB <= MAX_WEB_TYPECHECK_HEAP_MB);
  const { errors } = collectTopologyViolations();
  assert.deepEqual(errors, []);
});
