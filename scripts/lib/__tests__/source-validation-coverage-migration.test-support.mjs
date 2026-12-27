import assert from 'node:assert/strict';
import {
  FETCH_HEAD,
  NOT_REUSED,
  PRODUCT_SCREENSHOTS,
} from './source-validation-migration-constants.test-support.mjs';
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Job} Job */
/** Preserve the old coverage/build command and environment objects while
 * accepting only their explicit required parallel partition and early routing.
 * @param {Job} job
 */
export function normalizeCoverageMatrix(job) {
  const ratchet = job.steps?.find(
    step => step.name === 'Run changed-behavior coverage ratchet'
  );
  const runner = ratchet?.run
    ?.split('\n')
    .filter(
      line =>
        line.startsWith('pnpm --filter @jovie/web test:coverage') ||
        line.startsWith('node scripts/check-changed-test-coverage.mjs')
    )
    .join('\n');
  if (ratchet && runner) {
    ratchet.run = runner.replaceAll('$BASE_SHA', '$base_sha') + '\n';
  }
  if (job.strategy?.matrix?.proof === undefined) return job;
  assert.equal(job.name, 'Exact-head Coverage (${{ matrix.proof }})');
  assert.deepEqual(job.strategy, {
    'fail-fast': true,
    matrix: { proof: ['coverage', 'build'] },
  });
  const scope = job.steps.find(
    step => step.name === 'Select build-affecting diff'
  );
  const setup = job.steps.filter(
    step => step.uses === './.github/actions/setup-node-pnpm'
  );
  const coverage = job.steps.find(
    step => step.name === 'Run changed-behavior coverage ratchet'
  );
  assert.ok(scope && coverage);
  assert.equal(setup.length, 1);
  const scopeIndex = job.steps.indexOf(scope);
  assert.ok(scopeIndex > job.steps.findIndex(step => step.name === FETCH_HEAD));
  const plan = job.steps.find(step => step.id === 'coverage_plan');
  const selection = "steps.coverage_plan.outputs.selection != 'not-selected'";
  if (plan) {
    assert.equal(job.steps.indexOf(plan), scopeIndex + 1);
    assert.equal(plan.if, `matrix.proof == 'coverage' && ${NOT_REUSED}`);
    assert.equal(plan['continue-on-error'], undefined);
    assert.equal(
      coverage.if,
      `matrix.proof == 'coverage' && ${NOT_REUSED} && ${selection}`
    );
    assert.equal(
      setup[0].if,
      `${NOT_REUSED} && ((matrix.proof == 'coverage' && ${selection}) || (matrix.proof == 'build' && steps.scope.outputs.build == 'true'))`
    );
    job.steps.splice(scopeIndex + 1, 1);
  } else {
    assert.equal(coverage.if, `matrix.proof == 'coverage' && ${NOT_REUSED}`);
    assert.equal(
      setup[0].if,
      `${NOT_REUSED} && (matrix.proof == 'coverage' || (matrix.proof == 'build' && steps.scope.outputs.build == 'true'))`
    );
  }
  assert.equal(job.steps.indexOf(setup[0]), scopeIndex + 1);
  assert.equal(job.steps.indexOf(coverage), scopeIndex + 2);
  assert.equal(scope.if, `matrix.proof == 'build' && ${NOT_REUSED}`);
  if ('JOVIE_SOURCE_COVERAGE_CAP' in coverage.env) {
    assert.equal(coverage.env.JOVIE_SOURCE_COVERAGE_CAP, 'true');
    delete coverage.env.JOVIE_SOURCE_COVERAGE_CAP;
  }
  if (plan) {
    delete coverage.env.SELECTION;
    delete coverage.env.BASE_SHA;
    delete coverage.env.COVERAGE_PLAN;
  }
  scope.if = NOT_REUSED;
  coverage.if = NOT_REUSED;
  setup[0].if = NOT_REUSED;
  for (const name of [
    'Resolve Next build cache hour',
    'Restore Next build cache (read-only)',
    PRODUCT_SCREENSHOTS,
    'Build exact PR head',
    'Enforce authed route initial JS budgets',
    'Enforce route render modes and HTML weight',
    'Certify marketing SEO against prerendered HTML',
  ]) {
    const matches = job.steps.filter(step => step.name === name);
    assert.equal(matches.length, 1, name);
    const original = `${NOT_REUSED} && steps.scope.outputs.build == 'true'`;
    assert.equal(matches[0].if, `matrix.proof == 'build' && ${original}`, name);
    matches[0].if = original;
  }
  // Canonical serial order; no other reordering or command change is allowed.
  job.steps.splice(scopeIndex, 1);
  job.steps.splice(job.steps.indexOf(coverage) + 1, 0, scope);
  const normalized = { ...job, name: 'Exact-head Coverage' };
  delete normalized.strategy;
  return normalized;
}

/** @param {import('./source-validation-migration-constants.test-support.mjs').Workflow} baseline */
export function withRouteJsAttribution(baseline) {
  const expected = structuredClone(baseline);
  const steps = expected.jobs.coverage.steps;
  // Only the runner pin and two new blocking steps extend the PR build.
  const job = expected.jobs.coverage;
  assert.ok(job['runs-on']);
  job['runs-on'] = job['runs-on'].replaceAll('ubuntu-latest', 'ubuntu-24.04');
  const geometry = [
    {
      name: 'Install Chromium for public marketing controls',
      if: "matrix.proof == 'build' && steps.reuse.outputs.reuse != 'true' && steps.scope.outputs.build == 'true'",
      uses: './.github/actions/setup-playwright',
      with: {
        cache: 'restore',
      },
    },
    {
      name: 'Measure header and page buttons on the production build',
      if: "matrix.proof == 'build' && steps.reuse.outputs.reuse != 'true' && steps.scope.outputs.build == 'true'",
      'working-directory': 'apps/web',
      env: {
        BUTTON_BASE: '${{ github.event.pull_request.base.sha }}',
        NEXT_PUBLIC_APP_URL: 'http://localhost:3230',
        NEXT_PUBLIC_BETTER_AUTH_URL: 'http://localhost:3230',
        NEXT_PUBLIC_AUTH_MOCK: '1',
        NEXT_PUBLIC_AUTH_PROXY_DISABLED: '1',
        NEXT_PUBLIC_E2E_MODE: '1',
        BASE_URL: 'http://localhost:3230',
      },
      run: 'set -euo pipefail\nHOSTNAME=localhost PORT=3230 node .next/standalone/apps/web/server.js > "$RUNNER_TEMP/marketing-buttons.log" 2>&1 &\nserver=$!\ntrap \'kill "$server" 2>/dev/null || true\' EXIT\ncurl --fail --retry 15 --retry-connrefused --retry-delay 1 --silent --show-error "$BASE_URL/" -o /dev/null\nnode --import tsx scripts/marketing-button-geometry.ts\n',
    },
  ];
  if (!steps.some(step => step.name === geometry[0].name)) {
    const build = steps.findIndex(step => step.name === 'Build exact PR head');
    assert.ok(build >= 0);
    steps.splice(build + 1, 0, ...geometry);
  }

  const index = steps.findIndex(
    step => step.name === 'Enforce authed route initial JS budgets'
  );
  const path = '${{ runner.temp }}/route-js-attribution.json';
  assert.ok(index >= 0, 'coverage budget guard');
  steps[index] = {
    ...steps[index],
    id: 'route-js-budget',
    env: { ...steps[index].env, ROUTE_JS_DIAGNOSTIC_ARTIFACT: path },
  };
  const retention = {
    name: 'Retain route JS attribution',
    if: "failure() && steps.route-js-budget.outcome == 'failure'",
    uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
    with: {
      name: 'route-js-attribution',
      path,
      'if-no-files-found': 'ignore',
      'retention-days': 14,
    },
  };
  if (steps[index + 1]?.name === retention.name) steps[index + 1] = retention;
  else steps.splice(index + 1, 0, retention);
  return expected;
}
