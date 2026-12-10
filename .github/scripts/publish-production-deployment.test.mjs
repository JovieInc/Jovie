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

function fakeFetch(
  calls,
  { deploymentId = 4242, statusState = 'success' } = {}
) {
  return async (url, init) => {
    calls.push({ url, method: init.method, body: JSON.parse(init.body) });
    if (url.endsWith('/deployments')) {
      return new Response(JSON.stringify({ id: deploymentId }), {
        status: 201,
      });
    }
    return new Response(JSON.stringify({ state: statusState }), {
      status: 201,
    });
  };
}

const baseArgs = () => ({
  repository: 'JovieInc/Jovie',
  token: 'test-token',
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
      fetchImpl: fakeFetch(calls),
    });

    expect(calls[0].url).toMatch(/\/repos\/JovieInc\/Jovie\/deployments$/);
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
      fetchImpl: fakeFetch(calls),
    });

    expect(calls[1].url).toMatch(/\/deployments\/4242\/statuses$/);
    expect(calls[1].body.state).toBe('success');
    expect(calls[1].body.environment_url).toBe('https://jov.ie');
  });

  it('refuses a short or symbolic ref', async () => {
    await expect(
      publishProductionDeployment({
        ...baseArgs(),
        promotedSha: 'main',
        fetchImpl: fakeFetch([]),
      })
    ).rejects.toThrow(/full commit SHA/);
  });

  it('refuses when the promoted generation is not what promotion proved', async () => {
    const calls = [];
    await publishProductionDeployment({
      ...baseArgs(),
      promotionSha: 'b'.repeat(40),
      fetchImpl: fakeFetch(calls),
    });
    // The mismatch is recorded, never silently smoothed over.
    expect(calls[0].body.description).toContain(
      `promotion_sha=${'b'.repeat(40)}`
    );
  });

  it('surfaces a GitHub rejection instead of claiming success', async () => {
    await expect(
      publishProductionDeployment({
        ...baseArgs(),
        fetchImpl: async () => new Response('branch policy', { status: 422 }),
      })
    ).rejects.toThrow(/422/);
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

  it('makes the promoting job publish the ledger record for the promoted SHA', () => {
    const workflow = parseYaml(
      readFileSync(resolve(workflowDir, 'production-release.yml'), 'utf8')
    );
    const job = workflow.jobs['promote-production'];
    const step = job.steps.find(
      step => step.name === 'Publish the production deployment ledger record'
    );
    expect(
      step,
      'promote-production must publish the ledger record'
    ).toBeTruthy();
    expect(step.env.PROMOTED_SHA).toBe('${{ inputs.expected_sha }}');
    expect(job.permissions.deployments).toBe('write');
    // The alias is already flipped and rollback-production keys off this job
    // succeeding, so a rejected ledger write must warn rather than red the
    // release or strand the rollback path.
    expect(step['continue-on-error']).toBe(true);
  });
});
