import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { admitMarkerAliasEvidence } from '../../../.github/scripts/production-marker-alias-lease.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const EXPECTED_SHA = 'a'.repeat(40);
const DEPLOYMENT_ID = 'dpl_ExactGeneration';
const workflow =
  /** @type {{ jobs: Record<string, { steps: { id?: string, run?: string }[] }> }} */ (
    load(
      readFileSync(
        join(repository, '.github/workflows/production-controller.yml'),
        'utf8'
      )
    )
  );
const finalize = workflow.jobs['production-verified'].steps.find(
  step => step.id === 'finalize'
).run;

function finalizeExpressions(overrides = {}) {
  return {
    'steps.verify.outcome': 'success',
    'steps.verify.outputs.canonical_verified': 'true',
    'steps.verify.outputs.canonical_deployment_id': DEPLOYMENT_ID,
    'steps.verify.outputs.canonical_sha': EXPECTED_SHA,
    'needs.authorize-production.outputs.authorized': 'true',
    'needs.production-release.result': 'success',
    'needs.ci-public-profile-smoke.result': 'success',
    'needs.ci-post-deploy-auth-smoke.result': 'success',
    'needs.lighthouse-ci.result': 'success',
    'needs.production-public-profile-alias-gate.result': 'success',
    'needs.production-release.outputs.sentry_gate_status': 'passed',
    'needs.production-release.outputs.oauth_gate_status': 'passed',
    'github.repository': 'JovieInc/Jovie',
    'github.run_id': '1234',
    'github.run_attempt': '1',
    ...overrides,
  };
}

function runFinalize(overrides, boundarySha, env) {
  const root = mkdtempSync(join(tmpdir(), 'production-alias-marker-'));
  try {
    const evidence = join(root, 'release-lineage');
    const output = join(root, 'outputs');
    const marker = join(root, 'production-generation-verified.json');
    mkdirSync(evidence);
    writeFileSync(join(evidence, 'fleet-admission.json'), '{}');
    writeFileSync(
      join(evidence, 'release-risk-receipt.json'),
      '{"latency":{"mergeAt":"2026-10-03T00:00:00Z","targetP95Seconds":1800},"ovie":{},"certificationPacket":null}'
    );
    const expressions = finalizeExpressions(overrides);
    const script = finalize.replace(
      /\$\{\{\s*([^}]+?)\s*\}\}/g,
      (_, expression) => {
        if (!(expression in expressions))
          throw new Error(`Missing fixture value: ${expression}`);
        return expressions[expression];
      }
    );
    const result = spawnSync(
      'bash',
      ['-c', `bash() { printf '%s\n' "$BOUNDARY_SHA"; }\n${script}`],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          BOUNDARY_SHA: boundarySha,
          GITHUB_WORKSPACE: repository,
          GITHUB_OUTPUT: output,
          RUNNER_TEMP: root,
          AUTH_SMOKE_STATUS: 'passed',
          DEPLOYED_SHA: EXPECTED_SHA,
          DEPLOYMENT_ID,
          EXPECTED_SHA,
          RUN_WEB: 'true',
          SELECTED_LANES: 'web',
          WEB_EVIDENCE_SHA: EXPECTED_SHA,
          ...env,
        },
      }
    );
    const outputs = Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map(line => line.split('='))
    );
    return {
      result,
      outputs,
      marker: existsSync(marker)
        ? JSON.parse(readFileSync(marker, 'utf8'))
        : null,
    };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

describe('production alias lease at marker write-through', () => {
  it('holds historical recovery and equivalence markers against the original producer tombstone', () => {
    const checked = vi.fn(() => false);
    for (const { deploymentId, ...source } of [
      {
        deploymentId: 'dpl_Original',
        recoveredFromControllerRun: 12,
        recoveredFromControllerAttempt: 2,
      },
      {
        deploymentId: 'not-applicable',
        aliasLeaseSource: {
          deploymentId: 'dpl_Original',
          runId: 12,
          attempt: 2,
        },
      },
    ]) {
      const payload = {
        deploymentId,
        controllerRun: 44,
        controllerAttempt: 3,
        ...source,
      };
      expect(
        admitMarkerAliasEvidence(
          {
            state: 'verified',
            deploymentId,
            controllerRun: 44,
            controllerAttempt: 3,
          },
          {
            markers: [{ artifact: { id: 1 }, payload }],
            repo: 'JovieInc/Jovie',
            sha: EXPECTED_SHA,
          },
          true,
          checked
        )
      ).toBe('production_alias_lease_invalidation_unproven');
      expect(checked).toHaveBeenLastCalledWith('JovieInc/Jovie', 12, 2);
    }
  });

  it.each([
    ['true', 'failure', false],
    ['true', 'skipped', false],
    ['true', 'success', true],
    ['false', 'failure', true],
  ])(
    'enforcement %s with a %s lease check writes marker: %s',
    (enforce, outcome, writesMarker) => {
      const release = runFinalize({}, EXPECTED_SHA, {
        PRODUCTION_ALIAS_LEASE_ENFORCE: enforce,
        MARKER_LEASE_OUTCOME: outcome,
      });
      expect(release.result.status).toBe(writesMarker ? 0 : 1);
      expect(release.outputs.verified).toBe(String(writesMarker));
      expect(release.marker?.deploymentId).toBe(
        writesMarker ? DEPLOYMENT_ID : undefined
      );
    }
  );

  it('uses only the live deployed generation lease to attest a no-web marker', () => {
    const deployedGeneration = 'dpl_ExactGeneration';
    const skipped = Object.fromEntries(
      [
        'production-release',
        'ci-public-profile-smoke',
        'ci-post-deploy-auth-smoke',
        'lighthouse-ci',
        'production-public-profile-alias-gate',
      ].map(job => [`needs.${job}.result`, 'skipped'])
    );
    const equivalence = checked =>
      runFinalize(skipped, EXPECTED_SHA, {
        RELEASE_LANE: 'not_applicable',
        SELECTED_LANES: 'none',
        WEB_EVIDENCE_SHA: 'none',
        PRODUCTION_ALIAS_LEASE_ENFORCE: 'true',
        MARKER_LEASE_OUTCOME: 'success',
        EQUIVALENCE_LEASE_OUTCOME: checked,
        EQUIVALENCE_DEPLOYMENT_ID: deployedGeneration,
        EQUIVALENCE_LEASE_RUN: '8823',
        EQUIVALENCE_LEASE_ATTEMPT: '2',
      });
    expect(equivalence('failure').marker).toBeNull();
    expect(equivalence('success').marker).toMatchObject({
      deploymentId: 'not-applicable',
      aliasLeaseSource: {
        deploymentId: deployedGeneration,
        runId: '8823',
        attempt: '2',
      },
    });
  });
});
