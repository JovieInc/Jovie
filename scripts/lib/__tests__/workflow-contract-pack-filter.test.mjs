// ci-lane: script-contract-vitest
import { describe, expect, it } from 'vitest';
import {
  parseWorkflowContractPack,
  WORKFLOW_CONTRACT_PACK_COUNT,
  workflowContractPackOf,
  workflowContractTaskTitle,
} from '../workflow-contract-pack-filter.mjs';

describe('workflow-contract pack filter', () => {
  it('parses packs 1..N and rejects others', () => {
    expect(parseWorkflowContractPack(undefined)).toBeUndefined();
    expect(parseWorkflowContractPack('')).toBeUndefined();
    expect(parseWorkflowContractPack('1')).toBe(1);
    expect(parseWorkflowContractPack('2')).toBe(2);
    expect(parseWorkflowContractPack('3')).toBe(3);
    expect(parseWorkflowContractPack('4')).toBe(4);
    expect(() => parseWorkflowContractPack('0')).toThrow(/Invalid/);
    expect(() => parseWorkflowContractPack('5')).toThrow(/Invalid/);
  });

  it('assigns every title to exactly one stable pack', () => {
    const titles = [
      'ci-fast bounded parallel workflow > selects both critical and interaction files for non-main manual units',
      'ci-fast bounded parallel workflow > selects the runtime lane for changes confined to either runner setup support file',
      'CI diff selection on a divergent PR > ignores main-only changes for PRs while preserving exact combined-head and push diffs',
      'reads structural control paths from data, one alternative per line (JOV-6837)',
      'ci-fast bounded parallel workflow > runs onboarding recovery proof in active Source Validation for affected source, stories and specs',
    ];
    const packs = titles.map(workflowContractPackOf);
    expect(
      packs.every(pack => pack >= 1 && pack <= WORKFLOW_CONTRACT_PACK_COUNT)
    ).toBe(true);
    expect(new Set(packs).size).toBeGreaterThan(1);
    expect(titles.map(workflowContractPackOf)).toEqual(packs);
  });

  it('builds a full title from the vitest task suite chain', () => {
    const task = {
      name: 'leaf',
      suite: { name: 'parent', type: 'suite', suite: null },
    };
    expect(workflowContractTaskTitle(task)).toBe('parent > leaf');
  });
});
