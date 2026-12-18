import assert from 'node:assert/strict';
import test from 'node:test';
import { CI_TEST_TOPOLOGY_INVARIANT } from './ci-test-topology.mjs';

test('exports invariant id', () => {
  assert.equal(CI_TEST_TOPOLOGY_INVARIANT, 'JOV-INV-043');
});
