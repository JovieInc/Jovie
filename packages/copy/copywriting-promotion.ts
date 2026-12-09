import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  type CopywritingCase,
  scoreCopywritingCases,
} from './copywriting-eval.ts';

const defaultCorpus = new URL(
  '../../scripts/skill-evals/cases/copywriting.json',
  import.meta.url
);

export function snapshotCopywritingRules(cases: readonly CopywritingCase[]) {
  const ids = new Set<string>();
  for (const row of cases) {
    if (
      !row.id?.trim() ||
      ids.has(row.id) ||
      !row.before?.trim() ||
      !row.after?.trim()
    ) {
      throw new Error('Copywriting cases need unique IDs and both lines');
    }
    ids.add(row.id);
  }

  return {
    corpus: createHash('sha256').update(JSON.stringify(cases)).digest('hex'),
    cases: scoreCopywritingCases(cases).map((score, index) => {
      const expected = cases[index]?.detect;
      return {
        id: score.id,
        afterFindings: score.after.ruleFindings,
        detectsExpected: expected
          ? score.before.ruleFindings.includes(expected)
          : null,
      };
    }),
  };
}

type Snapshot = ReturnType<typeof snapshotCopywritingRules>;

export function compareCopywritingRules(
  baseline: Snapshot,
  candidate: Snapshot
) {
  if (
    !baseline.corpus ||
    baseline.corpus !== candidate.corpus ||
    baseline.cases.length === 0 ||
    baseline.cases.length !== candidate.cases.length
  ) {
    throw new Error('Score the same nonempty corpus with both rule versions');
  }
  const regressions: string[] = [];
  const improvements: string[] = [];
  for (const [index, before] of baseline.cases.entries()) {
    const after = candidate.cases[index];
    if (
      !after ||
      before.id !== after.id ||
      (before.detectsExpected === null) !== (after.detectsExpected === null)
    ) {
      throw new Error('Score the same cases in the same order');
    }
    if (
      (before.detectsExpected && !after.detectsExpected) ||
      after.afterFindings.some(rule => !before.afterFindings.includes(rule))
    ) {
      regressions.push(before.id);
    }
    if (
      (before.detectsExpected === false && after.detectsExpected) ||
      before.afterFindings.some(rule => !after.afterFindings.includes(rule))
    ) {
      improvements.push(before.id);
    }
  }
  return {
    promote: regressions.length === 0 && improvements.length > 0,
    improvements,
    regressions,
  };
}

if (import.meta.main) {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [command, first, second] = positionals;
  if (command === 'snapshot' && positionals.length <= 2) {
    const { copyChecks } = JSON.parse(
      readFileSync(first ?? defaultCorpus, 'utf8')
    );
    console.log(JSON.stringify(snapshotCopywritingRules(copyChecks), null, 2));
  } else if (
    command === 'compare' &&
    first &&
    second &&
    positionals.length === 3
  ) {
    const baseline = JSON.parse(readFileSync(first, 'utf8'));
    const candidate = JSON.parse(readFileSync(second, 'utf8'));
    const result = compareCopywritingRules(baseline, candidate);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.promote ? 0 : 1;
  } else {
    throw new Error(
      'Usage: copywriting-promotion.ts snapshot [corpus.json] | compare baseline.json candidate.json'
    );
  }
}
