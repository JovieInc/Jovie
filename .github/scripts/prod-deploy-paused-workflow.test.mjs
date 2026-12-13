import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

const skipWorkflow = readFileSync(
  fileURLToPath(
    new URL('../workflows/prod-deploy-paused-skip.yml', import.meta.url)
  ),
  'utf8'
);
const continuityWorkflow = readFileSync(
  fileURLToPath(
    new URL('../workflows/production-continuity.yml', import.meta.url)
  ),
  'utf8'
);

it('exposes reusable prod pause outputs without prod HTTP probes', () => {
  const doc = load(skipWorkflow);
  assert.equal(
    doc.on.workflow_call.outputs.skip_prod_http.value,
    '${{ jobs.gate.outputs.skip_prod_http }}'
  );
  assert.match(skipWorkflow, /prod-deploy-paused-gate\.mjs/);
  assert.doesNotMatch(skipWorkflow, /jov\.ie|summer\.jov\.ie/);
});

it('wires production continuity through the reusable gate', () => {
  assert.match(continuityWorkflow, /prod-deploy-paused-skip\.yml/);
  assert.match(continuityWorkflow, /PROD_DEPLOY_PAUSED_SKIP:/);
  assert.ok(
    continuityWorkflow.indexOf('prod-pause:') <
      continuityWorkflow.indexOf('observe:')
  );
});
