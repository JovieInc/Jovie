import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateE2eMatrixTopology } from './e2e-matrix-topology.mjs';

describe('E2E full matrix topology invariant', () => {
  it('matches the maintained workflow and topology module', () => {
    const errors = validateE2eMatrixTopology();
    assert.deepEqual(errors, [], errors.length ? errors.join('\n') : undefined);
  });
});
