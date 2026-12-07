import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  baselineProblem,
  commissioningProblem,
  commissioningTransitionProblem,
  commissionQualification,
  qualificationIsUncommissioned,
  readCommissioningPolicy,
} from '../golden-path-commissioning.mjs';
import { decideGate, WALK_SCHEMA } from '../golden-path-staging-gate.mjs';
import {
  blockingJourneyEvidenceRequired,
  evaluatePromotion,
} from '../promotion-journey-evidence.mjs';
import { gradeReleaseRange } from '../release-range-risk.mjs';
import {
  acceptedBaseline,
  commissioned,
  uncommissioned,
} from './fixtures/golden-path-commissioning.mjs';

const sha = 'b'.repeat(40);
const deploymentId = 'dpl_fixture';
const range = gradeReleaseRange({
  baseDeployedSha: 'a'.repeat(40),
  candidateSha: sha,
  paths: ['apps/web/lib/auth/session.ts'],
});
const failed = {
  schema: WALK_SCHEMA,
  state: 'failed',
  failingStep: 'claim-checkout',
  expectedSha: sha,
  observedSha: sha,
  observedDeploymentId: deploymentId,
  steps: ['surface', 'signup-shell'],
  unavailableReason: '',
};

describe('whole-flow commissioning is explicit and monotonic', () => {
  it('has an authorized pre-MVP policy without claiming auth or billing readiness', () => {
    const policy = readCommissioningPolicy();
    expect(commissioningProblem(policy)).toBeNull();
    expect(policy.qualification).toBe('golden-path-end-to-end');
    expect(['uncommissioned', 'commissioned']).toContain(policy.state);
  });

  it('requires accepted production proof, not one staging green or a mode toggle', () => {
    expect(
      commissioningProblem({ ...uncommissioned, state: 'commissioned' })
    ).not.toBeNull();
    expect(
      baselineProblem({ ...acceptedBaseline, environment: 'preview' })
    ).not.toBeNull();
    expect(
      baselineProblem({ ...acceptedBaseline, productionRunUrl: '' })
    ).not.toBeNull();
    expect(
      baselineProblem({
        ...acceptedBaseline,
        acceptedAt: '2026-12-01T00:00:00Z',
      })
    ).not.toBeNull();
    expect(commissionQualification(uncommissioned, acceptedBaseline)).toEqual(
      commissioned
    );
    expect(uncommissioned.acceptedBaseline).toBeNull();
  });

  it('does not downgrade or replace an established guarantee', () => {
    expect(
      commissioningTransitionProblem(commissioned, uncommissioned)
    ).toMatch(/cannot be downgraded/);
    expect(
      commissioningTransitionProblem(commissioned, {
        ...commissioned,
        acceptedBaseline: { ...acceptedBaseline, candidateSha: sha },
      })
    ).not.toBeNull();
    expect(() =>
      commissionQualification(commissioned, {
        ...acceptedBaseline,
        candidateSha: sha,
      })
    ).toThrow(/immutable/);
    expect(commissionQualification(commissioned, acceptedBaseline)).toEqual(
      commissioned
    );
    expect(
      commissioningTransitionProblem(uncommissioned, commissioned)
    ).toBeNull();
  });

  it('fails closed on missing or malformed policy', () => {
    expect(qualificationIsUncommissioned(null)).toBe(false);
    expect(
      commissioningProblem(
        readCommissioningPolicy('/missing/commissioning.json')
      )
    ).not.toBeNull();
    expect(evaluatePromotion({ range, commissioning: {} }).decision).toBe(
      'blocked'
    );
  });
});

describe('pre-MVP failures report without freezing staging or production', () => {
  it('admits the failed same-SHA unfinished checkout and keeps its red outcome', () => {
    const decision = decideGate({
      sha,
      deploymentId,
      walk: failed,
      commissioning: uncommissioned,
    });
    expect(decision).toMatchObject({
      decision: 'uncommissioned',
      failingStep: 'claim-checkout',
      reason: 'no_accepted_production_baseline',
    });
    expect(failed.state).toBe('failed');
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: { ...failed, failingStep: 'signup-shell' },
        commissioning: uncommissioned,
      }).decision
    ).toBe('uncommissioned');
  });

  it('keeps staging health, identity, missing results and supersession checks', () => {
    for (const walk of [
      null,
      { ...failed, failingStep: 'surface' },
      { ...failed, failingStep: 'walk-job-infrastructure' },
      { ...failed, observedSha: 'c'.repeat(40) },
      { ...failed, schema: 'unknown' },
    ])
      expect(
        decideGate({ sha, deploymentId, walk, commissioning: uncommissioned })
          .decision
      ).toBe('blocked');
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: { ...failed, state: 'superseded' },
        commissioning: uncommissioned,
      }).decision
    ).toBe('superseded');
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: { ...failed, state: 'passed', observedSha: 'c'.repeat(40) },
        commissioning: uncommissioned,
      }).decision
    ).toBe('blocked');
  });

  it('reports missing/red combined journey evidence without waiting for a blocking result', () => {
    const result = evaluatePromotion({ range, commissioning: uncommissioned });
    expect(result).toMatchObject({
      decision: 'uncommissioned',
      required: false,
      qualificationState: 'uncommissioned',
    });
    expect(result.perJourney).toEqual({
      auth: ['no evidence'],
      billing: ['no evidence'],
    });
    expect(result.reasons).toHaveLength(2);
    expect(blockingJourneyEvidenceRequired(range, uncommissioned)).toBe(false);
    expect(blockingJourneyEvidenceRequired(range, commissioned)).toBe(true);
  });

  it('does not waive exact production release identity', () => {
    expect(
      evaluatePromotion({ range: {}, commissioning: uncommissioned }).decision
    ).toBe('blocked');
    expect(
      evaluatePromotion({
        range: { ...range, baseDeployedSha: '' },
        commissioning: uncommissioned,
      }).decision
    ).toBe('blocked');
  });

  it('restores existing blocking semantics after explicit product acceptance', () => {
    expect(
      evaluatePromotion({ range, commissioning: commissioned }).decision
    ).toBe('blocked');
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: failed,
        commissioning: commissioned,
      }).decision
    ).toBe('blocked');
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: { ...failed, state: 'passed' },
        commissioning: commissioned,
      }).decision
    ).toBe('pass');
  });

  it('a real pass is truthful but cannot auto-commission the product guarantee', () => {
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: { ...failed, state: 'passed' },
        commissioning: uncommissioned,
      }).decision
    ).toBe('pass');
    expect(uncommissioned.state).toBe('uncommissioned');
    expect(uncommissioned.acceptedBaseline).toBeNull();
  });
});

const root = resolve(import.meta.dirname, '../../..');
const source = file => readFileSync(resolve(root, file), 'utf8');
const release = /** @type {any} */ (
  yamlLoad(source('.github/workflows/production-release.yml'))
);

describe('normal CI to staging to production reads the trusted commissioning policy', () => {
  it('retains the failed walk receipt while the gate owns the reusable workflow result', () => {
    const job = release.jobs['staging-golden-path-walk'];
    const walk = job.steps.find(step => step.id === 'walk');
    expect(walk.run).toContain('|| walk_exit=$?');
    expect(walk.run).toContain('exit_code=$walk_exit');
    expect(walk['continue-on-error']).toBeUndefined();
    expect(job.steps.find(step => step.id === 'record').run).toContain(
      'walk-job-infrastructure'
    );
    const gate = release.jobs['staging-golden-path-gate'];
    const checkout = gate.steps.find(
      step => step.with?.path === 'staging-gate-tooling'
    );
    expect(checkout.with.ref).toBe('${{ job.workflow_sha }}');
    expect(checkout.with['sparse-checkout']).toContain(
      '.github/ci-harness/golden-path-commissioning.json'
    );
    expect(gate.steps.find(step => step.id === 'gate').run).toBe(
      'node staging-gate-tooling/scripts/golden-path-staging-gate.mjs'
    );
  });

  it('allows uncommissioned admission at both receipt guards and preserves runtime proof', () => {
    const receipt = release.jobs['staging-deployment-receipt'];
    expect(receipt.if).toContain("decision == 'uncommissioned'");
    expect(
      receipt.steps.some(
        step =>
          step.name ===
          'Prove exact staging identity, privacy, and representative routes'
      )
    ).toBe(true);
    expect(receipt.steps.map(step => step.run ?? '').join('\n')).toContain(
      '== uncommissioned'
    );
    expect(source('scripts/golden-path-staging-gate.mjs')).toContain(
      "decision.decision === 'uncommissioned'"
    );
    expect(source('scripts/golden-path-staging-gate.mjs')).toContain(
      "if (decision.decision === 'pass')"
    );
    expect(source('scripts/lib/product-source-guards.mjs')).toContain(
      "id: 'golden-path-commissioning-transition'"
    );
  });

  it('ships policy and evaluator in both trusted production checkouts', () => {
    const checkouts = release.jobs['promote-production'].steps.filter(
      step => step.with?.path === 'promotion-gate-tooling'
    );
    expect(checkouts).toHaveLength(2);
    for (const checkout of checkouts) {
      expect(checkout.with.ref).toBe('${{ job.workflow_sha }}');
      expect(checkout.with['sparse-checkout']).toContain(
        'scripts/lib/golden-path-commissioning.mjs'
      );
      expect(checkout.with['sparse-checkout']).toContain(
        '.github/ci-harness/golden-path-commissioning.json'
      );
    }
  });
});

function recordWalk(raw, exitCode = '1') {
  const dir = mkdtempSync(resolve(tmpdir(), 'commissioning-walk-'));
  try {
    const file = resolve(dir, 'walk.json');
    const output = resolve(dir, 'output');
    writeFileSync(file, JSON.stringify(raw));
    writeFileSync(output, '');
    const script = release.jobs['staging-golden-path-walk'].steps.find(
      step => step.id === 'record'
    ).run;
    const run = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        WALK_RESULT_FILE: file,
        WALK_EXIT_CODE: exitCode,
        EXPECTED_SHA: sha,
        EXPECTED_DEPLOYMENT_ID: deploymentId,
        GITHUB_OUTPUT: output,
      },
    });
    expect(run.status, run.stderr).toBe(0);
    return Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map(line => {
          const pos = line.indexOf('=');
          return [line.slice(0, pos), line.slice(pos + 1)];
        })
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function controllerAccepts(receipt, policy = uncommissioned) {
  const controller = /** @type {any} */ (
    yamlLoad(source('.github/workflows/production-controller.yml'))
  );
  const script = controller.jobs['authorize-production'].steps.find(
    step => step.id === 'authorize'
  ).run;
  const start = script.indexOf('jq -e --arg sha "$staging_receipt_sha"');
  const firstQuote = script.indexOf("'", start);
  const lastQuote = script.indexOf(
    '\' "$staging_receipt_dir/staging-deployment-receipt.json"',
    firstQuote
  );
  const query = script.slice(firstQuote + 1, lastQuote);
  expect(start).toBeGreaterThan(0);
  expect(lastQuote).toBeGreaterThan(firstQuote);
  const result = spawnSync(
    'jq',
    [
      '-e',
      '--arg',
      'sha',
      sha,
      '--arg',
      'deployment',
      deploymentId,
      '--argjson',
      'uncommissionedAllowed',
      String(qualificationIsUncommissioned(policy)),
      query,
    ],
    { input: JSON.stringify(receipt), encoding: 'utf8' }
  );
  return result.status === 0;
}

function stagingReceipt(walk) {
  const decision = decideGate({
    sha,
    deploymentId,
    walk,
    commissioning: uncommissioned,
  });
  return {
    schema: 'jovie-staging-deployment/v1',
    terminal: true,
    state: 'current',
    sha,
    sourceCiRunId: '17',
    deploymentId,
    alias: 'staging.jov.ie',
    environment: 'preview',
    exactIdentity: 'passed',
    routeSmoke: 'passed',
    goldenPath: {
      sha,
      decision: decision.decision,
      qualification: 'golden-path-end-to-end',
      qualificationState: 'uncommissioned',
      walkState: walk.state,
      surface: walk.steps.includes('surface') ? 'passed' : 'unknown',
      deploymentId: walk.observedDeploymentId,
      failingStep: walk.failingStep,
      unavailableReason: walk.unavailableReason,
    },
  };
}

describe('actual raw receipt producer to production authorization consumer', () => {
  it('preserves a real failed walk and unavailable fixture as separate admitted outcomes', () => {
    const unavailable = {
      ...failed,
      state: 'unavailable',
      unavailableReason: 'stripe-test-custody-missing',
    };
    expect(recordWalk(failed).state).toBe('failed');
    expect(recordWalk(unavailable, '0').state).toBe('unavailable');
    expect(controllerAccepts(stagingReceipt(failed))).toBe(true);
    expect(controllerAccepts(stagingReceipt(unavailable))).toBe(true);
    expect(controllerAccepts(stagingReceipt(failed), commissioned)).toBe(false);
  });

  it('rejects skipped, missing, forged and output-injecting walk fields', () => {
    for (const raw of [
      { ...failed, state: 'skipped' },
      { ...failed, expectedSha: undefined },
      { ...failed, steps: undefined },
      { ...failed, observedDeploymentId: 'dpl_other' },
      { ...failed, failingStep: 'claim-checkout\nstate=passed' },
      { ...failed, unavailableReason: 'x\nstate=passed' },
    ])
      expect(recordWalk(raw).failing_step).toBe('walk-job-infrastructure');
    for (const code of ['', 'garbage', '0', '2'])
      expect(recordWalk(failed, code).failing_step).toBe(
        'walk-job-infrastructure'
      );
  });

  it('keeps exact deployment, safe surface and unknown decision blocking at the final consumer', () => {
    const good = stagingReceipt(failed);
    for (const bad of [
      { ...good, sha: 'c'.repeat(40) },
      { ...good, deploymentId: 'dpl_other' },
      { ...good, goldenPath: { ...good.goldenPath, decision: 'future-mode' } },
      { ...good, goldenPath: { ...good.goldenPath, surface: 'unknown' } },
      {
        ...good,
        goldenPath: { ...good.goldenPath, deploymentId: 'dpl_other' },
      },
      {
        ...good,
        goldenPath: { ...good.goldenPath, failingStep: 'stripe-custody' },
      },
    ])
      expect(controllerAccepts(bad)).toBe(false);
  });
});

it('the real walk rejects a live Stripe key before any advisory signup or missing fixture path', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'commissioning-live-key-'));
  try {
    const file = resolve(dir, 'walk.json');
    const run = spawnSync(
      'bash',
      ['.github/scripts/run-staging-golden-path-walk.sh'],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_WORKSPACE: root,
          WALK_STEPS: 'surface,signup-shell,claim-checkout',
          WALK_EXPECTED_SHA: sha,
          PROD_CERT_DEPLOYMENT_ID: deploymentId,
          WALK_RESULT_FILE: file,
          RUNNER_TEMP: dir,
          STRIPE_SECRET_KEY: 'sk_live_fixture',
          STRIPE_WEBHOOK_SECRET: '',
          WALK_PASSAGE_CUSTODY: 'unavailable',
        },
      }
    );
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).not.toContain('sk_live_fixture');
    const receipt = JSON.parse(readFileSync(file, 'utf8'));
    expect(receipt).toMatchObject({
      state: 'failed',
      failingStep: 'stripe-custody',
      steps: [],
    });
    expect(
      decideGate({
        sha,
        deploymentId,
        walk: receipt,
        commissioning: uncommissioned,
      }).decision
    ).toBe('blocked');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
