import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  publishProductionDeployment,
  RECEIPT_PREFIX,
} from './publish-production-deployment.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
const SHA = 'a'.repeat(40);

function fakeGh(calls, { deploymentId = 4242, fail } = {}) {
  return async (args, body) => {
    calls.push({ args, body });
    if (fail) throw new Error(fail);
    if (args.includes(`repos/JovieInc/Jovie/deployments`)) {
      return { id: deploymentId };
    }
    return { state: 'success' };
  };
}

const baseArgs = () => ({
  repository: 'JovieInc/Jovie',
  environment: 'Production – jovie',
  promotedSha: SHA,
  deploymentId: 'dpl_test',
  deploymentUrl: 'https://jov.ie',
  promotionSha: SHA,
});

describe('publishProductionDeployment', () => {
  it('creates the deployment against the promoted SHA, not the run head', async () => {
    const calls = [];
    const result = await publishProductionDeployment({
      ...baseArgs(),
      gh: fakeGh(calls),
    });

    expect(calls[0].args).toEqual([
      'api',
      '--method',
      'POST',
      'repos/JovieInc/Jovie/deployments',
    ]);
    expect(calls[0].body.ref).toBe(SHA);
    expect(calls[0].body.environment).toBe('Production – jovie');
    expect(calls[0].body.required_contexts).toEqual([]);
    expect(calls[0].body.production_environment).toBe(true);
    expect(calls[0].body.description).toContain(`${RECEIPT_PREFIX} sha=${SHA}`);
    expect(result).toEqual({
      recordId: 4242,
      statusState: 'success',
      promotedSha: SHA,
    });
  });

  it('marks the record successful with the immutable canonical URL', async () => {
    const calls = [];
    await publishProductionDeployment({
      ...baseArgs(),
      gh: fakeGh(calls),
    });

    expect(calls[1].args).toContain(
      'repos/JovieInc/Jovie/deployments/4242/statuses'
    );
    expect(calls[1].body.state).toBe('success');
    expect(calls[1].body.environment_url).toBe('https://jov.ie');
  });

  it('refuses a short or symbolic ref', async () => {
    await expect(
      publishProductionDeployment({
        ...baseArgs(),
        promotedSha: 'main',
        gh: fakeGh([]),
      })
    ).rejects.toThrow(/full commit SHA/);
  });

  it('records a promotion SHA mismatch instead of smoothing it over', async () => {
    const calls = [];
    await publishProductionDeployment({
      ...baseArgs(),
      promotionSha: 'b'.repeat(40),
      gh: fakeGh(calls),
    });

    expect(calls[0].body.description).toContain(
      `promotion_sha=${'b'.repeat(40)}`
    );
  });

  it('surfaces a GitHub rejection instead of claiming success', async () => {
    await expect(
      publishProductionDeployment({
        ...baseArgs(),
        gh: fakeGh([], { fail: 'command failed with exit 1: branch policy' }),
      })
    ).rejects.toThrow(/branch policy/);
  });
});

describe('production deployment ledger producers', () => {
  const workflowDir = resolve(REPO_ROOT, '.github/workflows');
  const ENVIRONMENT = 'Production – jovie';
  const DEPLOYING = new Set([
    'production-release.yml:promote-production',
    'production-release.yml:rollback-production',
    // Reaches production telemetry only after a verified promotion; it holds
    // SENTRY_AUTH_TOKEN, which is scoped to this environment.
    'production-release.yml:sentry-error-gate',
    'cost-anomaly-gate.yml:evaluate',
    'sentry-autofix-recurrence.yml:recurrence',
  ]);

  const environmentName = environment =>
    typeof environment === 'string'
      ? environment
      : environment && typeof environment === 'object'
        ? String(environment.name)
        : null;

  const boundJobs = () => {
    const bound = [];
    for (const file of readdirSync(workflowDir)) {
      if (!/\.ya?ml$/.test(file)) continue;
      const workflow = parseYaml(
        readFileSync(resolve(workflowDir, file), 'utf8')
      );
      for (const [id, job] of Object.entries(workflow?.jobs ?? {})) {
        if (!job || typeof job !== 'object') continue;
        if (environmentName(job.environment) === ENVIRONMENT) {
          bound.push(`${file}:${id}`);
        }
      }
    }
    return bound;
  };

  it('only lets a deployment or an environment-scoped observer bind the environment', () => {
    const unexpected = boundJobs().filter(job => !DEPLOYING.has(job));
    expect(
      unexpected,
      'A job that does not deploy must not bind Production – jovie: GitHub stamps a deployment record for the run head SHA, which names a commit that was never live. Read the secret from Doppler instead.'
    ).toEqual([]);
  });

  it('publishes the ledger record from its own job, keyed to the promoted SHA', () => {
    const workflow = parseYaml(
      readFileSync(resolve(workflowDir, 'production-release.yml'), 'utf8')
    );
    const job = workflow.jobs['publish-production-ledger'];
    expect(job, 'production-release must publish a ledger record').toBeTruthy();
    expect(job.needs).toEqual(['promote-production']);
    expect(job.permissions.deployments).toBe('write');
    // Its own job, not a step in promote-production: rollback-production keys
    // off that job succeeding, so a rejected write must not reach it.
    expect(workflow.jobs['promote-production'].permissions.deployments).toBe(
      undefined
    );
    // No environment binding: this job deploys nothing, so it must not stamp a
    // record of its own.
    expect(job.environment).toBeUndefined();
    const step = job.steps.find(entry => entry.run);
    expect(step.env.PROMOTED_SHA).toBe('${{ inputs.expected_sha }}');
    expect(step.env.PROMOTION_SHA).toBe(
      '${{ needs.promote-production.outputs.promotion_sha }}'
    );
    expect(step.run).toBe(
      'node .github/scripts/publish-production-deployment.mjs'
    );
  });
});
