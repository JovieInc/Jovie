/** Control-plane test tuples for prod deploy pause gate (keeps run-affected-tests lean). */
export const CI_CONTROL_PROD_DEPLOY_PAUSED_TESTS = [
  [
    '.github/scripts/prod-deploy-paused-gate.test.mjs',
    '.github/scripts/prod-deploy-paused-gate.mjs',
    [
      '--test-coverage-lines=90',
      '--test-coverage-branches=85',
      '--test-coverage-functions=85',
    ],
  ],
  ['.github/scripts/prod-deploy-paused-workflow.test.mjs', null, []],
];
