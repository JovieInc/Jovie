import assert from 'node:assert/strict';

// Source Validation steps that run the trusted base copy of an anti-slop guard.
export const BRAND_STEP = 'Check brand spelling in PR text and commit messages';
export const DOCS_FIRST_STEP =
  'Check added code uses the library or platform way (docs first)';

const SHARED_ENV = {
  PR_BODY: '${{ github.event.pull_request.body }}',
  HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
  BASE_BRANCH: '${{ github.base_ref }}',
};

const GUARDS = [
  {
    name: BRAND_STEP,
    script: 'brand-name-messages',
    env: {
      PR_TITLE: '${{ github.event.pull_request.title }}',
      ...SHARED_ENV,
    },
  },
  { name: DOCS_FIRST_STEP, script: 'docs-first', env: SHARED_ENV },
];

/** Each step blocks, runs in bash and executes the base copy over the PR.
 * @param {{name?: string, shell?: string, if?: string, run?: string,
 *   env?: Record<string, string>, 'continue-on-error'?: boolean}[]} steps
 */
export function assertTrustedAntiSlopSteps(steps) {
  for (const { name, script, env } of GUARDS) {
    const step = steps.find(candidate => candidate.name === name);
    assert.ok(step, name);
    assert.equal(step.shell, 'bash', name);
    assert.equal(step.if, undefined, name);
    assert.equal(step['continue-on-error'], undefined, name);
    assert.deepEqual(step.env, env, name);
    const run = String(step.run);
    assert.match(run, /git archive "\$trusted_ref" scripts\/anti-slop/);
    const guard = `"$guard_root/scripts/anti-slop/${script}.mjs"`;
    assert.ok(run.includes(`node ${guard} "$trusted_ref" "$HEAD_SHA"`), name);
  }
}
