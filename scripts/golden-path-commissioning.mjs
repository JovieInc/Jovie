#!/usr/bin/env node
// Explicit product-guarantee acceptance; a green run never calls commission.
// check validates the candidate against the trusted branch's accepted baseline.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  COMMISSIONING_FILE,
  commissioningProblem,
  commissioningTransitionProblem,
  commissionQualification,
  readCommissioningPolicy,
} from './lib/golden-path-commissioning.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { baseline: { type: 'string' }, out: { type: 'string' } },
});
if (positionals[0] === 'check') {
  const git = args => {
    const result = spawnSync('git', args, {
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (result.status !== 0)
      throw new Error(
        `cannot verify commissioning transition: git ${args[0]} failed`
      );
    return result.stdout.trim();
  };
  const base =
    process.env.SOURCE_GUARD_TRUSTED_REF ||
    git(['rev-parse', `origin/${process.env.GITHUB_BASE_REF || 'main'}`]);
  if (!/^[0-9a-f]{40}$/u.test(base))
    throw new Error('commissioning needs the exact trusted policy revision');
  const present = git([
    'ls-tree',
    '--name-only',
    base,
    '--',
    COMMISSIONING_FILE,
  ]);
  const next = readCommissioningPolicy(resolve(COMMISSIONING_FILE));
  const problem = present
    ? commissioningTransitionProblem(
        JSON.parse(git(['show', `${base}:${COMMISSIONING_FILE}`])),
        next
      )
    : commissioningProblem(next);
  if (problem) throw new Error(problem);
  console.log(`Golden Path commissioning transition is valid (${next.state}).`);
} else if (positionals[0] === 'commission' && values.baseline && values.out) {
  const next = commissionQualification(
    readCommissioningPolicy(),
    JSON.parse(readFileSync(values.baseline, 'utf8'))
  );
  writeFileSync(values.out, `${JSON.stringify(next, null, 2)}\n`);
  console.log(
    `Commissioned ${next.qualification} from accepted production baseline ${next.acceptedBaseline.candidateSha}.`
  );
} else {
  throw new Error(
    'usage: golden-path-commissioning.mjs check | commission --baseline receipt.json --out policy.json'
  );
}
