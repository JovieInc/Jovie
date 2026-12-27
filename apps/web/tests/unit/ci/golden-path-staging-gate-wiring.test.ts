import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// Founder clarification (2026-12-06): the unfinished pre-MVP complete journey
// cannot freeze releases. Admission retains the truthful qualification state
// and requires independent surface/identity proof on the exact deployment.

type Step = {
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
};
type Job = {
  needs?: string[];
  if?: string;
  environment?: string;
  steps: Step[];
};

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');
const release = parseYaml(read('.github/workflows/production-release.yml')) as {
  jobs: Record<string, Job>;
};
const controller = read('.github/workflows/production-controller.yml');
const stagingController = read('.github/workflows/staging-controller.yml');
const postdeploy = read('.github/workflows/postdeploy-probes.yml');

function job(id: string): Job {
  const found = release.jobs[id];
  if (!found) throw new Error(`production-release.yml has no job ${id}`);
  return found;
}
function step(owner: Job, name: string): Step {
  const found = owner.steps.find(entry => entry.name === name);
  if (!found) throw new Error(`no step ${name}`);
  return found;
}

describe('Golden Path staging gate wiring', () => {
  const walk = job('staging-golden-path-walk');
  const gate = job('staging-golden-path-gate');
  const receipt = job('staging-deployment-receipt');

  it('walks staging with the shared script, bound to the candidate SHA, after the alias is current', () => {
    expect(walk.needs).toEqual(['deploy-staging', 'alias-staging']);
    expect(walk.if).toContain("inputs.release_mode == 'staging'");
    expect(walk.if).toContain(
      "needs.alias-staging.outputs.is_current == 'true'"
    );
    expect(walk.environment).toBe('Preview – jovie');
    const run = step(
      walk,
      'Walk homepage, signup and paid Stripe TEST checkout on staging'
    );
    expect(String(run.run)).toContain('run-staging-golden-path-walk.sh');
    expect(run.env).toMatchObject({
      WALK_STEPS: 'surface,signup-shell,claim-checkout',
      WALK_EXPECTED_SHA: '${{ inputs.expected_sha }}',
      STRIPE_SECRET_KEY: '${{ secrets.STRIPE_SECRET_KEY }}',
      STRIPE_WEBHOOK_SECRET: '${{ secrets.STRIPE_WEBHOOK_SECRET }}',
      STAGING_DOPPLER_TOKEN: '${{ secrets.DOPPLER_TOKEN_STG }}',
      PROD_CERT_DEPLOYMENT_ID: '${{ needs.deploy-staging.outputs.deploy_id }}',
    });
  });

  it('reads the sign-in code from the isolated staging DB, never prod (JOV-16647)', () => {
    const script = read('.github/scripts/run-staging-golden-path-walk.sh');
    const checkout = script.slice(script.indexOf('if wants claim-checkout;'));
    const wrapper = checkout.indexOf(
      'node --import tsx "$GITHUB_WORKSPACE/apps/web/scripts/run-staging-canary.ts" --'
    );
    expect(wrapper).toBeGreaterThan(0);
    expect(wrapper).toBeLessThan(checkout.indexOf('playwright test'));
    expect(checkout).toContain(
      'STAGING_DOPPLER_TOKEN="${STAGING_DOPPLER_TOKEN:-}"'
    );
    expect(checkout).toContain(
      'PROD_CERT_DEPLOYMENT_ID="${PROD_CERT_DEPLOYMENT_ID:-}"'
    );
    expect(checkout).toContain('STAGING_CANARY_KEEP_RESET_BEARER=1');
    expect(
      checkout.slice(0, checkout.indexOf('run_playwright_step claim-checkout'))
    ).toContain('unavailable claim-checkout staging-test-custody-missing');
  });

  it('guards the anonymous shell without requiring a credential receipt or auth setup', () => {
    const script = read('.github/scripts/run-staging-golden-path-walk.sh');
    const signup = script.slice(
      script.indexOf('if wants signup-shell;'),
      script.indexOf('if wants claim-checkout;')
    );
    expect(signup).toContain('env -u PLAYWRIGHT_DYNAMIC_SECRETS_FILE');
    expect(signup).toContain('-u PLAYWRIGHT_VERCEL_BYPASS_SECRET');
    expect(signup).toContain('guard-playwright-artifacts.mjs');
    expect(signup).toContain('--project=chromium --no-deps');
    expect(signup).toContain('fail signup-shell');

    const checkout = script.slice(script.indexOf('if wants claim-checkout;'));
    expect(checkout).toContain('PLAYWRIGHT_DYNAMIC_SECRETS_FILE=');
    expect(checkout).toContain('guard-playwright-artifacts.mjs');
    const spec = read('apps/web/tests/e2e/canary-claim-checkout.spec.ts');
    expect(spec).toContain('recordPlaywrightSensitiveValues([code])');
    expect(spec).toContain(
      'recordPlaywrightSensitiveValues([verificationCode])'
    );
  });

  it('keeps one staging walk: post-deploy walks its own same-build preview', () => {
    expect(postdeploy).not.toContain('run-staging-golden-path-walk.sh');
    expect(postdeploy).not.toMatch(/^\s+WALK_STEPS:/m);
  });

  it('decides in a gate that is red only when blocked and records every outcome', () => {
    expect(gate.needs).toEqual(['staging-golden-path-walk', 'deploy-staging']);
    expect(gate.if).toContain(
      "needs.staging-golden-path-walk.result == 'failure'"
    );
    const run = step(gate, 'Decide the Golden Path gate');
    expect(String(run.run)).toContain('scripts/golden-path-staging-gate.mjs');
    expect(run.env).toMatchObject({
      LINEAR_API_KEY: '${{ secrets.LINEAR_API_KEY }}',
    });
    expect(step(gate, 'Upload gate decision and bypass audit').if).toContain(
      'always()'
    );
  });

  it('turns the walk job red, after recording it, when the walk did not pass', () => {
    const last = walk.steps.at(-1);
    expect(last?.name).toBe('Fail the job when the walk did not pass');
    expect(last?.if).toContain('always()');
    expect(last?.if).toContain("steps.record.outputs.state != 'passed'");
    expect(last?.if).toContain("steps.record.outputs.state != 'superseded'");
    expect(last?.run).toMatch(/::error[^\n]*\n\s*exit 1/);
    expect(walk.steps.at(-2)?.name).toBe('Upload walk result');
  });

  it('writes the staging receipt only for an allowed admission verdict', () => {
    for (const condition of [
      "needs.staging-golden-path-gate.result == 'success'",
      "needs.staging-golden-path-gate.outputs.decision == 'pass'",
      "needs.staging-golden-path-gate.outputs.decision == 'uncommissioned'",
      "needs.staging-golden-path-gate.outputs.decision == 'bypass'",
    ])
      expect(receipt.if).toContain(condition);
    const write = String(
      step(receipt, 'Write typed staging deployment receipt').run
    );
    expect(write).toContain('GOLDEN_PATH_DECISION:-}" == pass');
    expect(write.indexOf('GOLDEN_PATH_DECISION')).toBeLessThan(
      write.indexOf('jovie-staging-deployment/v1')
    );
    expect(write).toContain('goldenPath: {');
  });

  it('requires a completed passing Golden Path in the production controller', () => {
    expect(controller).toContain('.goldenPath.sha == $sha');
    expect(controller).toContain('.goldenPath.decision == "pass"');
    expect(controller).toContain('.goldenPath.walkState == "passed"');
    expect(controller).not.toContain(
      '.goldenPath.decision == "uncommissioned"'
    );
    expect(controller).not.toContain('.goldenPath.decision == "bypass"');
  });

  it('reports a blocked gate as the staging failure and a superseded walk as neutral', () => {
    expect(stagingController).toContain(
      'GOLDEN_PATH_DECISION: "${{ needs.staging-release.outputs.staging_gate_decision }}"'
    );
    expect(stagingController).toContain(
      '"${GOLDEN_PATH_DECISION:-}" = blocked'
    );
    expect(stagingController).toContain(
      '"${GOLDEN_PATH_DECISION:-}" = superseded'
    );
  });
});
