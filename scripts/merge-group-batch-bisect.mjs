#!/usr/bin/env node
// JOV-18432: scripted batch bisect — name one failing PR, re-queue siblings.
// Probes are supplied by the caller (CI re-runs or cached check results).

import { pathToFileURL } from 'node:url';
import { bisectBatchFailure } from './lib/merge-queue-guard.mjs';

/**
 * @param {number[]} prNumbers
 * @param {(subset: number[]) => boolean} subsetPasses
 */
export function planMergeGroupBatchBisect(prNumbers, subsetPasses) {
  const ids = prNumbers.map(n => `pr-${n}`);
  const probe = subset => {
    const nums = subset.map(id => Number(String(id).replace(/^pr-/, '')));
    return subsetPasses(nums);
  };
  const result = bisectBatchFailure(ids, probe);
  return {
    schema: 'jovie-merge-group-batch-bisect/v1',
    culpritPr: result.culprit
      ? Number(String(result.culprit).replace(/^pr-/, ''))
      : null,
    requeuePrs: result.requeued.map(id =>
      Number(String(id).replace(/^pr-/, ''))
    ),
    bisectSteps: result.bisectSteps,
    batchFailed: result.batchFailed,
  };
}

function readInput() {
  const raw = process.env.MERGE_GROUP_BATCH_BISECT_JSON;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  const input = readInput();
  if (
    !input ||
    !Array.isArray(input.prNumbers) ||
    !Array.isArray(input.passingSubsets)
  ) {
    console.error(
      'Usage: MERGE_GROUP_BATCH_BISECT_JSON=\'{"prNumbers":[1,2,3],"passingSubsets":[[1],[2]]}\' node scripts/merge-group-batch-bisect.mjs'
    );
    process.exitCode = 1;
  } else {
    const passing = new Set(
      input.passingSubsets.map(subset =>
        [...subset]
          .map(Number)
          .sort((a, b) => a - b)
          .join(',')
      )
    );
    const decision = planMergeGroupBatchBisect(input.prNumbers, subset => {
      const key = [...subset].sort((a, b) => a - b).join(',');
      return passing.has(key);
    });
    console.log(JSON.stringify(decision));
  }
}
