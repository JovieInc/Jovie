import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// Founder rule (2026-11-28): "the golden path being green should be a blocker
// to a deployment." Production only promotes a SHA that has a staging receipt,
// and the receipt exists only when the Golden Path walk passed on staging
// serving that exact SHA, or an audited repair bypass applied.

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
    });
  });

  it('shares one walk script with the post-deploy canary instead of copying it', () => {
    expect(postdeploy).toContain('run-staging-golden-path-walk.sh');
    expect(postdeploy).toContain('WALK_STEPS: surface,claim-checkout');
    expect(postdeploy).not.toMatch(/^\s+WALK_EXPECTED_SHA:/m);
  });

  it('decides in a gate that is red only when blocked and records every outcome', () => {
    expect(gate.needs).toEqual(['staging-golden-path-walk']);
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

  it('writes the staging receipt only for a passing or bypassed gate', () => {
    for (const condition of [
      "needs.staging-golden-path-gate.result == 'success'",
      "needs.staging-golden-path-gate.outputs.decision == 'pass'",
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

  it('keeps production-controller from authorizing a receipt without a Golden Path verdict', () => {
    expect(controller).toContain('.goldenPath.sha == $sha');
    expect(controller).toContain('.goldenPath.decision == "pass"');
    expect(controller).toContain('.goldenPath.decision == "bypass"');
  });

  it('reports a blocked gate as the staging failure and a superseded walk as neutral', () => {
    expect(stagingController).toContain(
      'GOLDEN_PATH_DECISION: "${{ needs.staging-release.outputs.staging_gate_decision }}"'
    );
    expect(stagingController).toContain('"$GOLDEN_PATH_DECISION" = blocked');
    expect(stagingController).toContain('"$GOLDEN_PATH_DECISION" = superseded');
  });
});
