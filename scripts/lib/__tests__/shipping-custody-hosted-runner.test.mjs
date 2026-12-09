import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'js-yaml';
import {
  SHIPPING_CUSTODY_HOSTED_RUNNER,
  SHIPPING_CUSTODY_PINNED_JOBS,
} from '../shipping-custody-runner.mjs';

const workflowsDir = new URL('../../../.github/workflows/', import.meta.url);

/** @typedef {{ jobs?: Record<string, { 'runs-on'?: unknown, 'continue-on-error'?: boolean }> }} WorkflowDoc */

function jobRunsOn(workflowFile, jobId) {
  /** @type {WorkflowDoc} */
  const doc = load(readFileSync(new URL(workflowFile, workflowsDir), 'utf8'));
  const job = doc.jobs?.[jobId];
  assert.ok(job, `${workflowFile}#${jobId} missing`);
  return job['runs-on'];
}

test('shipping custody jobs pin hosted runner (no RUNNER_CONTROL_PLANE)', () => {
  for (const [file, id] of SHIPPING_CUSTODY_PINNED_JOBS) {
    const runsOn = jobRunsOn(file, id);
    const serialized =
      typeof runsOn === 'string' ? runsOn : JSON.stringify(runsOn);
    assert.doesNotMatch(
      serialized,
      /RUNNER_CONTROL_PLANE/,
      `${file}#${id} must not read vars.RUNNER_CONTROL_PLANE`
    );
    if (file === 'pr-fleet-rules.yml' && id === 'fleet') {
      assert.equal(runsOn, SHIPPING_CUSTODY_HOSTED_RUNNER);
      continue;
    }
    if (file === 'pr-targets-main.yml' && id === 'pr-targets-main') {
      assert.match(serialized, /ubuntu-24\.04/);
      assert.match(serialized, /MERGE_GATE_POOL/);
      continue;
    }
    assert.equal(runsOn, SHIPPING_CUSTODY_HOSTED_RUNNER, `${file}#${id}`);
  }
});

test('lane-fix-relay wake-red is Gem-optional acceleration only', () => {
  const runsOn = jobRunsOn('lane-fix-relay.yml', 'wake-red');
  assert.deepEqual(runsOn, ['self-hosted', 'Linux', 'X64', 'jovie-fixed']);
});
