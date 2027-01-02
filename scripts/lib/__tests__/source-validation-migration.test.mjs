import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { assertOriginalJobMutationRejection } from './source-validation-mutation-cases.test-support.mjs';
import { withValidationReleaseCaches } from './source-validation-release-cache.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
const root = resolve(import.meta.dirname, '../../..');
const workflow = /** @type {Workflow} */ (
  load(
    readFileSync(
      resolve(root, '.github/workflows/source-validation.yml'),
      'utf8'
    )
  )
);
const baseline = /** @type {Workflow} */ (
  load(
    execFileSync(
      'git',
      ['show', 'origin/main:.github/workflows/source-validation.yml'],
      { cwd: root, encoding: 'utf8' }
    )
  )
);

test('owned step additions never excuse changed original jobs or extra steps', () => {
  if (
    process.env.CI_FAST_LANES_OUT?.endsWith('/ci-fast-lanes-structural.json')
  ) {
    throw new Error('JOV-18718 deliberate merged-tree test failure');
  }
  assertOriginalJobMutationRejection(
    workflow,
    withValidationReleaseCaches(baseline)
  );
});
