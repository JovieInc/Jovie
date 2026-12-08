import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MQ_PARITY_ENROLL_CHECK_NAMES } from '../lib/merge-enroll-confidence.mjs';

test('closed MQ parity twins are not left as kind gap exemptions', () => {
  const policy = JSON.parse(
    readFileSync(join(process.cwd(), '.github/merge-queue-parity.json'), 'utf8')
  );
  const parityJobs = new Set(Object.keys(policy.parity ?? {}));
  for (const entry of policy.exemptions ?? []) {
    if (entry.kind !== 'gap') continue;
    assert.ok(
      !parityJobs.has(entry.job),
      `${entry.job} has a PR twin but remains a gap exemption`
    );
  }
});

test('merge-enroll confidence watches every closed parity job with a named PR check', () => {
  const policy = JSON.parse(
    readFileSync(join(process.cwd(), '.github/merge-queue-parity.json'), 'utf8')
  );
  const storybook = policy.parity?.['ci.yml#ci-storybook-surfaces'];
  assert.ok(storybook?.pr?.startsWith('source-validation.yml#'));
  assert.equal(MQ_PARITY_ENROLL_CHECK_NAMES.length, 1);
  assert.equal(
    MQ_PARITY_ENROLL_CHECK_NAMES[0],
    'Storybook Surface Matrix (PR parity)'
  );
});
