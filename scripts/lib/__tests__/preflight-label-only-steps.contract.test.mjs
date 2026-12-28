import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { deriveSteps, WORKFLOW_PATH } from '../../preflight.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const LABEL_ONLY = 'runs only on PR edit or label events';

/** @param {string} condition */
const skipFor = condition =>
  deriveSteps(
    JSON.stringify({
      jobs: { deterministic: { steps: [{ if: condition, run: 'false' }] } },
    }),
    'deterministic'
  )[0].skip;

test('a step limited to edit or label events never runs in the local gate', () => {
  for (const action of ['edited', 'labeled', 'unlabeled'])
    assert.equal(skipFor(`github.event.action == '${action}'`), LABEL_ONLY);
  assert.equal(skipFor("github.event.action == 'synchronize'"), '');
  assert.equal(skipFor("matrix.lane == 'lint'"), '');
});

test('the CI-only quota client step is the only workflow step skipped for this reason', () => {
  const steps = deriveSteps(readFileSync(resolve(ROOT, WORKFLOW_PATH), 'utf8'));
  assert.deepEqual(
    steps.filter(step => step.skip === LABEL_ONLY).map(step => step.name),
    ['Prime Node toolcache (no GitHub API manifest call)']
  );
});
