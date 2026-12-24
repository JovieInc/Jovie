import assert from 'node:assert/strict';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */

const TOKEN = '${{ github.token }}';
const READ = 'bash -c "$GIT_READ" git ';
export const REFRESH_BASE = 'Refresh the base tip before PR code runs';
const FETCH = 'git fetch --no-tags origin "${{ github.base_ref }}"\n';

/** Environment a tokened workflow step needs when a test runs it.
 * @param {{ env?: Record<string, string> }} workflow
 */
export function gitReadEnv(workflow) {
  const helper = workflow.env?.GIT_READ;
  assert.ok(helper, 'the workflow defines GIT_READ');
  return { GIT_READ: helper, GIT_READ_TOKEN: 'fixture-token' };
}

/** Steps that receive the token, including YAML aliases in other jobs.
 * @param {Workflow} workflow
 */
export const tokenedSteps = workflow =>
  Object.entries(workflow.jobs).flatMap(([job, { steps = [] }]) =>
    steps
      .filter(step => step.env?.GIT_READ_TOKEN !== undefined)
      .map(step => ({ job, step }))
  );

/** @param {string} run @param {string} before @param {string} after */
function replaceOnce(run, before, after) {
  assert.equal(run.split(before).length, 2, before);
  return run.replace(before, () => after);
}

/** Undo only the reviewed authenticated-read change, so the comparison with
 * the original jobs still covers every other command and field.
 * @param {Workflow} workflow
 */
export function withoutGitReads(workflow) {
  const result = structuredClone(workflow);
  if (!result.env?.GIT_READ) return result;
  delete result.env.GIT_READ;
  // YAML aliases share one step object between jobs.
  for (const step of new Set(tokenedSteps(result).map(entry => entry.step))) {
    assert.equal(step.env.GIT_READ_TOKEN, TOKEN, step.name);
    delete step.env.GIT_READ_TOKEN;
    step.run = replaceOnce(step.run, READ, 'git ').replace(
      /^\s*unset GIT_READ_TOKEN\n/mu,
      ''
    );
  }
  const source = result.jobs.deterministic;
  const refresh = source.steps.findIndex(step => step.name === REFRESH_BASE);
  assert.deepEqual(source.steps[refresh], {
    name: REFRESH_BASE,
    if: "matrix.lane != 'control-contracts' && steps.reuse.outputs.reuse != 'true'",
    shell: 'bash',
    env: { BASE_REF: '${{ github.base_ref }}' },
    run: 'set -euo pipefail\ngit fetch --no-tags origin "$BASE_REF"\n',
  });
  source.steps.splice(refresh, 1);
  for (const [name, before, after] of [
    [
      'Run deterministic source contract',
      '= "${{ github.event.pull_request.base.sha }}"\nfi\n',
      `= "\${{ github.event.pull_request.base.sha }}"\nelse\n  ${FETCH}fi\n`,
    ],
    [
      'Check layout-guard pen contracts are still rendered',
      'trusted_ref=',
      `${FETCH}trusted_ref=`,
    ],
    [
      'Lint changed web files against the shadcn baseline',
      'base_sha=',
      `${FETCH}base_sha=`,
    ],
  ]) {
    const index = source.steps.findIndex(step => step.name === name);
    assert.ok(index >= refresh, `${name} runs after the base refresh`);
    source.steps[index].run = replaceOnce(
      source.steps[index].run,
      before,
      after
    );
  }
  return result;
}
