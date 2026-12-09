import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  budgets,
  emitBudgetErrors,
  evaluate,
  references,
} from '../../agent-context/check.mjs';
import { classifyMergeGroupFailure } from '../../merge-group-failure-hold.mjs';
import {
  paddedAgentsOverBudget,
  seedAgentContextSplit,
} from './fixtures/seed-agent-context-split.mjs';

describe('instruction contract budget diagnostics', () => {
  it('requires exclusively valid capped-file budget errors, including actual evaluator diagnostics', () => {
    const dir = mkdtempSync(join(tmpdir(), 'instruction-errors-'));
    try {
      for (const file of [...Object.keys(budgets), ...references]) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), '# Valid\n');
      }
      writeFileSync(join(dir, 'CLAUDE.md'), paddedAgentsOverBudget());
      seedAgentContextSplit(dir);
      symlinkSync('CLAUDE.md', join(dir, 'AGENTS.md'));
      const decide = annotationText =>
        classifyMergeGroupFailure({
          conclusion: 'failure',
          failedSteps: ['Evaluate repository instruction contracts'],
          annotationText,
          changedFiles: ['docs/agent-context/RESULTS.md'],
        });
      const pure = evaluate(dir);
      expect(pure.errors).toEqual([
        `CLAUDE.md: ${pure.sizes['CLAUDE.md']} bytes exceeds 6000`,
      ]);
      expect(decide(pure.errors.join('\n'))).toBe('base-branch');
      writeFileSync(
        join(dir, 'docs/agent-context/RESULTS.md'),
        '[missing](missing.md)'
      );
      const mixed = evaluate(dir);
      expect(mixed.errors).toEqual([
        ...pure.errors,
        'docs/agent-context/RESULTS.md: broken link missing.md',
      ]);
      const emitted = [];
      emitBudgetErrors(mixed.errors, error => emitted.push(error));
      expect(emitted).toEqual(mixed.errors.map(error => `::error::${error}`));
      for (const text of [
        mixed.errors.join('\n'),
        'CLAUDE.md: 6000 bytes exceeds 6000',
        'CLAUDE.md: 5 bytes exceeds 6000',
        'CLAUDE.md: 9007199254740992 bytes exceeds 6000',
        'other.md: 6081 bytes exceeds 6000',
        'CLAUDE.md: 6081 bytes exceeds 0',
        'Info: CLAUDE.md: 6081 bytes exceeds 6000',
        'CLAUDE.md: 6081 bytes exceeds 6000\nmissing: DESIGN.md',
        'CLAUDE.md: 6081 bytes exceeds 6000\nProcess completed with exit code 2.',
      ])
        expect(decide(text), text).toBe('unclassified');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
