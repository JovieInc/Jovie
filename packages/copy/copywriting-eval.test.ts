import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  type CopywritingCase,
  scoreCopywritingCases,
} from './copywriting-eval.ts';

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
