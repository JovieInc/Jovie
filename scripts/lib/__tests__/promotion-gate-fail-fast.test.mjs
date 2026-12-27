import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const job = /** @type {any} */ (
  yamlLoad(
    readFileSync(
      resolve(root, '.github/workflows/production-release.yml'),
      'utf8'
    )
  )
).jobs['promote-production'];
const names = job.steps.map(s => s.name);
const gateStep = job.steps.find(s => s.id === 'journey-gate');

describe('fail-fast pre-promotion journey preflight', () => {
  it('blocks idle missing or red evidence before the staged production build', () => {
    const stage = job.steps.find(s => s.id === 'stage-production');
    const preflight = job.steps.find(s => s.id === 'journey-preflight');
    const preflightTooling = job.steps.find(
      s => s.name === 'Checkout trusted promotion preflight tooling'
    );
    const lateTooling = job.steps.find(
      s => s.name === 'Checkout trusted promotion gate tooling'
    );
    expect(preflight).toBeDefined();
    expect(preflightTooling).toBeDefined();
    expect(names.indexOf(preflightTooling.name)).toBe(
      names.indexOf(preflight.name) - 1
    );
    expect(names.indexOf(preflight.name)).toBeLessThan(
      names.indexOf(stage.name)
    );
    expect(names.indexOf(lateTooling.name)).toBe(
      names.indexOf(gateStep.name) - 1
    );
    expect(preflightTooling.name).not.toBe(lateTooling.name);
    expect(preflight.if).toContain(
      "steps.mutation-head.outputs.is_current == 'true'"
    );
    expect(preflight['continue-on-error']).toBeUndefined();
    expect(preflight.run).not.toContain('|| true');
    expect(preflight.env.GH_TOKEN).toBe('${{ github.token }}');
    expect(
      names.some(name =>
        /Mint read-only Jovie Bot token for journey preflight/.test(name)
      )
    ).toBe(false);
    const firstAppToken = job.steps.findIndex(s =>
      /create-github-app-token@/.test(s.uses ?? '')
    );
    expect(firstAppToken).toBeGreaterThan(names.indexOf(stage.name));
    expect(preflight.run).toContain('--wait-seconds 0 --defer-in-flight true');
    expect(preflight.run).not.toContain('--wait-seconds 900');
    expect(preflight.run).toContain('rm -rf "$gate_tools"');
    expect(preflight.run).toContain('failure_subtype=journey_gate_blocked');
    expect(gateStep.run).toContain('--wait-seconds 900');
    expect(gateStep.run).not.toContain('--defer-in-flight');
    expect(preflightTooling.with.repository).toBe(
      '${{ job.workflow_repository }}'
    );
    expect(preflightTooling.with.ref).toBe('${{ job.workflow_sha }}');
    expect(preflightTooling.with.path).toBe('promotion-gate-tooling');
    expect(preflightTooling.with['persist-credentials']).toBe(false);
    expect(preflightTooling.with['sparse-checkout']).toBe(
      lateTooling.with['sparse-checkout']
    );
    expect(job.outputs.failure_subtype).toContain(
      'steps.domain-guard.outputs.failure_subtype || steps.journey-preflight.outputs.failure_subtype || steps.stage-production.outputs.failure_subtype'
    );
  });
});

it('routes either blocking gate to the single main incident, with no manual override', () => {
  const yaml = file =>
    /** @type {any} */ (
      yamlLoad(readFileSync(resolve(root, '.github/workflows', file), 'utf8'))
    );
  const release = yaml('production-release.yml');
  expect(
    release.on.workflow_call.inputs.promotion_journey_override
  ).toBeUndefined();
  const jobs = release.jobs;
  for (const id of ['journey-preflight', 'journey-gate']) {
    const step = jobs['promote-production'].steps.find(s => s.id === id);
    expect(step.run).toContain('failure_subtype=journey_gate_blocked');
    expect(step.run).not.toContain('--override');
  }
  const reports = jobs['remediation-vercel-deploy'].steps.filter(s => s.run);
  const main = yaml('golden-path.yml').jobs['ci-golden-path-report'].steps.find(
    s => s.run?.includes('golden-path-nightly-intake')
  );
  expect(reports).toHaveLength(2);
  expect(reports[0].if).toContain("failure_subtype == 'journey_gate_blocked'");
  expect(reports[0].run).toBe(main.run);
  expect(reports[0].env.GOLDEN_PATH_RESULT).toBe('failure');
  expect(reports[1].if).toContain("failure_subtype != 'journey_gate_blocked'");
});
