import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  applyConstants,
  compare,
  FORMAL_DIR,
  parseResult,
} from './run-models.mjs';

describe('formal-model ratchet', () => {
  test('rewrites named constants and rejects unknown ones', () => {
    const source = 'const A = 1;\nconst B = false; // note\n';
    assert.equal(
      applyConstants(source, { B: true }),
      'const A = 1;\nconst B = true; // note\n'
    );
    assert.throws(() => applyConstants(source, { C: 1 }), /C not found/u);
  });

  test('reads pass, violation and crash output', () => {
    assert.deepEqual(
      parseResult('Model checking completed. No error has been found.', 0),
      { outcome: 'pass' }
    );
    assert.deepEqual(
      parseResult('Error: Invariant noPaidLockout is violated.', 12),
      { outcome: 'violation', invariant: 'noPaidLockout' }
    );
    assert.deepEqual(parseResult('TypeError: boom', 1), { outcome: 'error' });
    assert.deepEqual(parseResult('No error has been found.', 1), {
      outcome: 'error',
    });
  });

  test('blocks new violations, stale debt, dead probes and crashes', () => {
    const pass = { id: 'p', expect: 'pass' };
    const debt = {
      id: 'd',
      expect: 'violation',
      invariant: 'inv',
      kind: 'debt',
      issue: 'JOV-1',
    };
    const probe = {
      id: 'q',
      expect: 'violation',
      invariant: 'inv',
      kind: 'probe',
    };
    const ok = { outcome: 'pass' };
    const bad = { outcome: 'violation', invariant: 'inv' };
    assert.equal(compare(pass, ok), null);
    assert.match(compare(pass, bad), /new violation of inv/u);
    assert.equal(compare(debt, bad), null);
    assert.match(compare(debt, ok), /paid down \(JOV-1\)/u);
    assert.match(compare(probe, ok), /no longer finds/u);
    assert.match(
      compare(debt, { outcome: 'violation', invariant: 'other' }),
      /other failed/u
    );
    assert.match(compare(pass, { outcome: 'error' }), /did not finish/u);
  });

  test('every baseline case names a model and constants that exist', () => {
    const baseline = JSON.parse(
      readFileSync(join(FORMAL_DIR, 'baseline.json'), 'utf8')
    );
    assert.match(baseline.tool, /^tla@\d+\.\d+\.\d+$/u);
    const ids = new Set();
    for (const testCase of baseline.cases) {
      assert.ok(!ids.has(testCase.id), `duplicate case ${testCase.id}`);
      ids.add(testCase.id);
      const source = readFileSync(join(FORMAL_DIR, testCase.model), 'utf8');
      applyConstants(source, testCase.constants ?? {});
      assert.ok(['pass', 'violation'].includes(testCase.expect));
      if (testCase.expect === 'violation') {
        assert.ok(testCase.invariant, `${testCase.id} names its invariant`);
        assert.ok(['debt', 'probe'].includes(testCase.kind), testCase.id);
        if (testCase.kind === 'debt') assert.ok(testCase.issue, testCase.id);
        assert.match(
          source,
          new RegExp(`export const ${testCase.invariant} =`, 'u')
        );
      }
    }
  });
});
