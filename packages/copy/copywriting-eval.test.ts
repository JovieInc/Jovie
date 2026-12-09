import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  type CopywritingCase,
  scoreCopywritingCases,
} from './copywriting-eval.ts';

import {
  compareCopywritingRules,
  snapshotCopywritingRules,
} from './copywriting-promotion.ts';

const { copyChecks }: { copyChecks: CopywritingCase[] } = JSON.parse(
  readFileSync(
    new URL(
      '../../scripts/skill-evals/cases/copywriting.json',
      import.meta.url
    ),
    'utf8'
  )
);

const baseline = JSON.parse(
  readFileSync(
    new URL('./copywriting-eval-scores.json', import.meta.url),
    'utf8'
  )
);

it('keeps the frozen copywriting scores reviewable', () => {
  expect(copyChecks.length).toBeGreaterThanOrEqual(30);
  expect(new Set(copyChecks.map(row => row.id)).size).toBe(copyChecks.length);
  expect(scoreCopywritingCases(copyChecks)).toEqual(baseline);
});

it.each(copyChecks.filter(row => row.detect))(
  'catches $id with a passing rewrite',
  row => {
    const [result] = scoreCopywritingCases([row]);
    expect.assert(result !== undefined);
    expect(result.before.ruleFindings).toContain(row.detect);
    expect(result.after.ruleFindings).not.toContain(row.detect);
  }
);

it('requires an improvement on the same corpus before promoting copy rules', () => {
  const suite = snapshotCopywritingRules(copyChecks);
  expect(compareCopywritingRules(suite, suite).promote).toBe(false);
  expect(() =>
    compareCopywritingRules(
      suite,
      snapshotCopywritingRules(copyChecks.slice(1))
    )
  ).toThrow('same nonempty corpus');

  const missedRule = structuredClone(suite);
  const [first] = missedRule.cases;
  expect.assert(first !== undefined);
  first.detectsExpected = false;
  expect(compareCopywritingRules(missedRule, suite)).toEqual({
    promote: true,
    improvements: [first.id],
    regressions: [],
  });

  const sideEffect = structuredClone(suite);
  const [, affected] = sideEffect.cases;
  expect.assert(affected !== undefined);
  affected.afterFindings.push('false-positive');
  expect(compareCopywritingRules(missedRule, sideEffect)).toEqual({
    promote: false,
    improvements: [first.id],
    regressions: [affected.id],
  });

  expect(compareCopywritingRules(suite, missedRule)).toEqual({
    promote: false,
    improvements: [],
    regressions: [first.id],
  });
});
