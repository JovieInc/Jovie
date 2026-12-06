import { resolve } from 'node:path';
import test from 'node:test';
import { assertOriginalJobMutationRejection } from './source-validation-mutation-cases.test-support.mjs';
import {
  loadSourceValidationWorkflows,
  withValidationReleaseCaches,
} from './source-validation-release-cache.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
const root = resolve(import.meta.dirname, '../../..');
const { workflow, baseline } =
  /** @type {{workflow: Workflow, baseline: Workflow}} */ (
    loadSourceValidationWorkflows(root)
  );

test('owned step additions never excuse changed original jobs or extra steps', () => {
  assertOriginalJobMutationRejection(
    workflow,
    withValidationReleaseCaches(baseline)
  );
});
