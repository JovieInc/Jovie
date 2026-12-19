import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { formalModelInputs } from '../lib/product-source-guards.mjs';
import {
  applyConstants,
  checkerPackageName,
  compare,
  FORMAL_DIR,
  mapProblems,
  modelFilesOnDisk,
  parseResult,
  readBaseline,
  resolveChecker,
  selectModels,
} from './run-models.mjs';

describe('formal-model ratchet', () => {
  test('installs the pinned checker once into a private prefix', () => {
    const calls = [];
    const run = (command, args) => {
      calls.push([command, ...args]);
      return { status: 0 };
    };
    const checker = resolveChecker('tla@0.0.22', '/fake-prefix/checker', {
      env: {},
      run,
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(0, 2), ['npm', 'install']);
    assert.ok(calls[0].includes('--prefix'));
    assert.equal(calls[0].at(-1), 'tla@0.0.22');
    assert.equal(checker.command, process.execPath);
    assert.deepEqual(checker.args, [
      '/fake-prefix/checker/node_modules/tla/dist/cli.js',
    ]);
  });

  test('a failed checker install fails loudly instead of crashing each case', () => {
    assert.throws(
      () =>
        resolveChecker('tla@0.0.22', '/fake-prefix/checker', {
          env: {},
          run: () => ({ status: 1, stderr: 'E404' }),
        }),
      /could not install the formal checker tla@0\.0\.22: E404/u
    );
  });

  test('TLA_CLI reuses a local checker without installing', () => {
    const checker = resolveChecker('tla@0.0.22', '/unused', {
      env: { TLA_CLI: '/opt/tla/cli.js' },
      run: () => assert.fail('must not install'),
    });
    assert.deepEqual(checker.args, ['/opt/tla/cli.js']);
  });

  test('reads the package name from a pinned spec', () => {
    assert.equal(checkerPackageName('tla@0.0.22'), 'tla');
    assert.equal(checkerPackageName('@scope/tla@1.2.3'), '@scope/tla');
    assert.equal(checkerPackageName('tla'), 'tla');
  });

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

  test('every model on disk mirrors app sources that exist', () => {
    assert.deepEqual(mapProblems(readBaseline(), modelFilesOnDisk()), []);
  });

  test('the map flags missing entries, moved sources and orphan cases', () => {
    const baseline = {
      models: { 'a.tla.ts': { sources: ['apps/web/gone.ts'] } },
      cases: [{ id: 'x', model: 'b.tla.ts' }],
    };
    const problems = mapProblems(
      baseline,
      ['a.tla.ts', 'c.tla.ts'],
      () => false
    );
    assert.ok(problems.some(p => /c\.tla\.ts has no "models" entry/u.test(p)));
    assert.ok(problems.some(p => /gone\.ts, which no longer exists/u.test(p)));
    assert.ok(problems.some(p => /a\.tla\.ts has no cases/u.test(p)));
    assert.ok(problems.some(p => /unknown model b\.tla\.ts/u.test(p)));
  });

  test('a PR runs only the models whose file or sources it touches', () => {
    const baseline = {
      models: {
        'billing.tla.ts': { sources: ['apps/web/lib/billing/'] },
        'signup.tla.ts': { sources: ['apps/web/lib/auth/gate.ts'] },
      },
    };
    assert.deepEqual(selectModels(baseline, ['apps/web/lib/billing/x.ts']), [
      'billing.tla.ts',
    ]);
    assert.deepEqual(
      selectModels(baseline, ['scripts/formal/models/signup.tla.ts']),
      ['signup.tla.ts']
    );
    assert.deepEqual(
      selectModels(baseline, ['apps/web/lib/auth/gate.tsx']),
      []
    );
    assert.deepEqual(selectModels(baseline, ['docs/x.md']), []);
    assert.equal(
      selectModels(baseline, ['scripts/formal/run-models.mjs']).length,
      2
    );
    assert.equal(selectModels(baseline, null).length, 2);
  });

  test('the source guard wakes on every mirrored source', () => {
    const inputs = formalModelInputs();
    for (const entry of Object.values(readBaseline().models)) {
      for (const source of entry.sources) {
        const probe = source.endsWith('/') ? `${source}x.ts` : source;
        assert.ok(inputs.test(probe), `${source} wakes formal-models`);
      }
    }
    assert.ok(!inputs.test('docs/README.md'));
  });
});
