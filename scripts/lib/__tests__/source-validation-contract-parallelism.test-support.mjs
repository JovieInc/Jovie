import assert from 'node:assert/strict';

/** @param {import('./source-validation-migration-constants.test-support.mjs').Workflow} workflow @param {boolean} required */
export function normalizeContractParallelism(workflow, required) {
  const matches = workflow.jobs.unit.steps.filter(
    step => step.name === 'Run CI contract tests read from disk'
  );
  if (
    !required &&
    !matches.some(step => step.run?.includes('--fileParallelism'))
  )
    return;
  assert.equal(matches.length, 1);
  const serial = String.raw`set -euo pipefail
# Same command and quarantine as the merge group's structural web lane.
command="$(node -e "import('./scripts/ci-fast-lanes.mjs').then(m => process.stdout.write(m.webCiContractTestsCommand()))")"
bash -c "$command"
`;
  const parallel = serial
    .replace(
      "# Same command and quarantine as the merge group's structural web lane.",
      "# Same selection and quarantine as the merge group's structural web lane.\n# This dedicated runner overlaps two isolated contract files."
    )
    .replace(
      'bash -c "$command"',
      'bash -c "$command --fileParallelism --maxWorkers=2"'
    );
  assert.equal(matches[0].run, parallel);
  matches[0].run = serial;
}
