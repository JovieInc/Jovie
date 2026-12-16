import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFleetRules,
  intentEvalFinding,
  intentEvalMode,
} from './pr-fleet-rules.mjs';

const proof =
  '## Blast radius\nWhat could break: receipt warnings.\nProof: node --test scripts/pr-fleet-receipt.test.mjs';
const check = (body, files) =>
  evaluateFleetRules({ pr: { title: 'feat: render', body }, files });
test('4b: user-facing output needs an audience-intent receipt (warn until calibrated)', () => {
  const ui = [{ filename: 'apps/web/components/features/home/Hero.tsx' }];
  const result = check(proof, ui);
  assert.deepEqual(result.errors, []);
  assert.match(
    result.warnings.join('\n'),
    /intent-eval: .*Hero\.tsx.*pnpm output:check/
  );
  for (const line of [
    'Intent-eval: jovie.intent-eval/v1 run=20261101T004533-28f688b8 verdict=pass score=88 passes=2 sha256=abc mission="x"',
    'Output-check: jovie.output-check/v1 run=20261101T004533-28f688b8 verdict=fail mode=warn gates=copy:pass',
    'Intent-eval: n/a - server-only refactor, no rendered change',
  ])
    assert.deepEqual(check(`${proof}\n${line}`, ui).warnings, []);
  assert.equal(
    intentEvalFinding(
      ['apps/web/components/a/A.test.tsx', 'scripts/x.mjs'],
      ''
    ),
    null
  );
  assert.match(
    intentEvalFinding(
      [
        'apps/web/app/a/page.tsx',
        'apps/web/app/b/page.tsx',
        'apps/web/app/c/page.tsx',
        'apps/web/app/d/page.tsx',
      ],
      'Intent-eval: n/a'
    ),
    /, \.\.\./
  );
  assert.equal(intentEvalMode(), 'warn');
  assert.equal(
    intentEvalMode(() => '{"mode":"enforce"}'),
    'enforce'
  );
  assert.equal(
    intentEvalMode(() => {
      throw new Error('missing');
    }),
    'warn'
  );
});
