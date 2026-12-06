import assert from 'node:assert/strict';

export const REFERENCE_PACK_STEP = 'Verify the UI reference pack';

/** @param {import('./source-validation-migration-constants.test-support.mjs').Job} job */
export function assertReferencePackStep(job) {
  const referenceSteps = job.steps?.filter(
    step => step.name === REFERENCE_PACK_STEP
  );
  assert.equal(referenceSteps?.length, 1);
  const referenceStep = referenceSteps[0];
  assert.equal(referenceStep.if, "matrix.lane == 'components'");
  assert.equal(referenceStep['continue-on-error'], undefined);
  assert.deepEqual(referenceStep.env, {
    EXPECTED_HEAD: '${{ github.event.pull_request.head.sha }}',
    BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    PR_BODY: '${{ github.event.pull_request.body }}',
  });
  assert.match(
    referenceStep.run,
    /runReferencePackGuard\(process\.env\.PR_BODY/
  );
  assert.match(referenceStep.run, /process\.exitCode = result\.code/);
}
