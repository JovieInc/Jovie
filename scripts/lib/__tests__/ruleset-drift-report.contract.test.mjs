import { describe, expect, it, vi } from 'vitest';
import {
  formatRulesetDriftReport,
  reportRulesetDrift,
} from '../ruleset-drift-report.mjs';

const errors = [
  'live native merge_queue max_entries_to_build must be 4 (observed 8)',
  'live ruleset missing aggregates: check-vercel-function-size',
];

describe('ruleset drift report', () => {
  it('annotates every drift line so failure intake can name the job', () => {
    const { annotations, summary } = formatRulesetDriftReport(errors, {
      rulesetId: 10512119,
    });
    expect(annotations).toEqual([
      '::error title=Merge queue ruleset drift::live native merge_queue max_entries_to_build must be 4 (observed 8)',
      '::error title=Merge queue ruleset drift::live ruleset missing aggregates: check-vercel-function-size',
    ]);
    expect(summary).toContain('Live ruleset `10512119`');
    expect(summary).toContain(`- ${errors[0]}`);
  });

  it('escapes workflow-command metacharacters in messages', () => {
    const { annotations } = formatRulesetDriftReport(['50% drift\nnext'], {
      rulesetId: 1,
    });
    expect(annotations[0]).toBe(
      '::error title=Merge queue ruleset drift::50%25 drift%0Anext'
    );
  });

  it('writes annotations and the step summary only inside GitHub Actions', () => {
    const log = vi.fn();
    const append = vi.fn();
    expect(
      reportRulesetDrift(errors, {
        rulesetId: 10512119,
        env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: 'step-summary.md' },
        log,
        append,
      })
    ).toBe(true);
    expect(log).toHaveBeenCalledTimes(2);
    expect(append).toHaveBeenCalledWith(
      'step-summary.md',
      expect.stringContaining('## Merge queue ruleset drift')
    );

    const quietLog = vi.fn();
    expect(
      reportRulesetDrift(errors, { rulesetId: 1, env: {}, log: quietLog })
    ).toBe(false);
    expect(
      reportRulesetDrift([], {
        rulesetId: 1,
        env: { GITHUB_ACTIONS: 'true' },
        log: quietLog,
      })
    ).toBe(false);
    expect(quietLog).not.toHaveBeenCalled();
  });
});
