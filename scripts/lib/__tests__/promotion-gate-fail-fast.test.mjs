import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { buildJourneyEvidence } from '../journey-evidence-builder.mjs';
import { evaluatePromotion } from '../promotion-journey-evidence.mjs';
import { commissioned } from './fixtures/golden-path-commissioning.mjs';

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

const yaml = file =>
  /** @type {any} */ (
    yamlLoad(readFileSync(resolve(root, '.github/workflows', file), 'utf8'))
  );
it('isolates capped provider contracts from per-push journey secrets', () => {
  const golden = yaml('golden-path.yml');
  expect(JSON.stringify(golden)).not.toMatch(
    /secrets\.(?:SPOTIFY_CLIENT_ID|SPOTIFY_CLIENT_SECRET|MUSICFETCH_API_TOKEN)/
  );
  expect(golden.jobs['ci-golden-path'].env.JOURNEY_PROVIDER_FIXTURES).toBe(
    'spotify,musicfetch'
  );
  const live = yaml('live-contract.yml');
  expect(Object.keys(live.on).sort()).toEqual([
    'repository_dispatch',
    'workflow_dispatch',
  ]);
  expect(live.on.repository_dispatch.types).toEqual(['clock_live_contract']);
  expect(live.permissions).toEqual({ contents: 'read' });
  expect(live.jobs['live-contract'].environment).toBe('live-contract');
  expect(
    live.jobs['live-contract'].steps.some(
      step => step.uses === './.github/actions/setup-node-pnpm'
    )
  ).toBe(true);
  expect(
    live.jobs['live-contract'].steps.find(
      step => step.with?.name === 'live-contract-receipt'
    ).if
  ).toBe('always()');
});

it('preserves auth/billing promotion requirements with auxiliary music fixtures', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const range = {
    schema: 'jovie.release-range-risk/v1',
    candidateSha: 'a'.repeat(40),
    affects: { auth: true },
  };
  const docs = buildJourneyEvidence({
    report: {
      suites: [
        {
          specs: [
            {
              file: 'golden-path.spec.ts',
              tests: [
                {
                  status: 'expected',
                  expectedStatus: 'passed',
                  results: [{ status: 'passed' }],
                },
              ],
            },
          ],
        },
      ],
    },
    candidateSha: range.candidateSha,
    runId: '99',
    runUrl: 'https://example.test/run/99',
    stepOutcome: 'success',
    stripeMode: 'test',
    completedAt: now,
    providerFixtures: ['spotify', 'musicfetch'],
  });
  const gate = evidence =>
    evaluatePromotion({ range, evidence, now, commissioning: commissioned })
      .decision;
  expect(docs.every(doc => doc.mocked === false)).toBe(true);
  expect(
    docs.every(doc => doc.providerFixtures.join(',') === 'spotify,musicfetch')
  ).toBe(true);
  expect(gate(docs)).toBe('pass');
  expect(gate(docs.map(doc => ({ ...doc, mocked: true })))).toBe('blocked');
  expect(
    gate(
      docs.map(doc => ({ ...doc, providers: [{ name: 'auth', mode: 'mock' }] }))
    )
  ).toBe('blocked');
  expect(
    gate(
      docs.map(doc => ({
        ...doc,
        tests: { total: 1, passed: 0, failed: 0, skipped: 1 },
      }))
    )
  ).toBe('blocked');
});
