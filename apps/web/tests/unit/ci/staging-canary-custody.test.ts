import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
const loadWorkflow = (name: string) =>
  parseYaml(
    readCiWorkflowShellSource(
      resolve(
        import.meta.dirname,
        `../../../../../.github/workflows/${name}.yml`
      )
    )
  ) as {
    jobs: Record<
      string,
      { environment: string; needs: string[]; steps: Step[] }
    >;
  };
const workflow = loadWorkflow('staging-checkout-certification');
const job = workflow.jobs['preview-certification']!;
const step = (name: string) => job.steps.find(item => item.name === name)!;

describe('staging paid canary workflow custody', () => {
  it('binds OTP database resolution to existing staging custody before the guarded browser', () => {
    const walk = step(
      'Prove fresh signup and the assigned original TEST Checkout journey'
    );
    expect(job.environment).toBe('Preview – jovie');
    expect(walk.run).toContain(
      '--only-secrets=DATABASE_URL,CRON_SECRET --no-fallback'
    );
    expect(walk.env?.STAGING_DOPPLER_TOKEN).toBe(
      '${{ secrets.DOPPLER_TOKEN_STG }}'
    );
    expect(walk.run).toContain(
      'node --import tsx "$GITHUB_WORKSPACE/apps/web/scripts/run-staging-canary.ts" --'
    );
    expect(walk.run).toContain(
      'node "$GITHUB_WORKSPACE/.github/scripts/guard-playwright-artifacts.mjs" --run --'
    );
    expect(walk.run!.indexOf('run-staging-canary.ts')).toBeLessThan(
      walk.run!.indexOf('guard-playwright-artifacts.mjs')
    );
    expect(walk.env?.STRIPE_SECRET_KEY).toBe(
      '${{ secrets.STRIPE_SECRET_KEY }}'
    );
    expect(walk.env?.STRIPE_WEBHOOK_SECRET).toBe(
      '${{ secrets.STRIPE_WEBHOOK_SECRET }}'
    );
  });

  it('checks out the trusted Preview harness without persisting Git credentials', () => {
    const checkout = job.steps[0];
    expect(checkout.uses).toMatch(/^actions\/checkout@[a-f0-9]{40}$/);
    expect(checkout.with).toEqual({
      ref: '${{ github.sha }}',
      'fetch-depth': 1,
      'persist-credentials': false,
    });
    const target = workflow.jobs['preview-certification-target'];
    const resolvePreview = target.steps.find(
      item => item.name === 'Resolve the authenticated same-build Preview'
    );
    expect(resolvePreview).toBeDefined();
    expect(job.needs).toContain('preview-certification-target');
    expect(job.needs).toContain('verify-staging-alias-for-checkout');
    const verifier = workflow.jobs['verify-staging-alias-for-checkout'];
    expect(verifier?.needs).toEqual([
      'resolve-target',
      'preview-certification-target',
    ]);
    const controls = workflow.jobs['preview-certification-controls'];
    expect(controls.needs).toEqual(job.needs);
    expect(controls.steps).toEqual(job.steps);
  });

  it('keeps the production auth smoke checkout bound to the served build', () => {
    const authSmoke = loadWorkflow('postdeploy-probes').jobs['auth-smoke'];
    const checkouts = authSmoke.steps.filter(item =>
      item.uses?.startsWith('actions/checkout@')
    );
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0]?.with).toMatchObject({
      ref: '${{ needs.resolve-target.outputs.commit_sha }}',
      'persist-credentials': false,
    });
    expect(
      authSmoke.steps.some(item => item.run?.includes('run-staging-canary.ts'))
    ).toBe(false);
  });
  it('injects the independent production reference and verifies the exact runtime DB before deploying', () => {
    const release = parseYaml(
      readCiWorkflowShellSource(
        resolve(
          import.meta.dirname,
          '../../../../../.github/workflows/production-release.yml'
        )
      )
    ) as {
      jobs: Record<string, { env?: Record<string, string>; steps: Step[] }>;
    };
    const deploy = release.jobs['deploy-staging'];
    expect(deploy.env?.PROD_DATABASE_HOST).toBe(
      '${{ vars.PROD_DATABASE_HOST }}'
    );
    const runtime = deploy.steps.find(
      item => item.name === 'Deploy (staging preview, prebuilt)'
    )?.run;
    expect(runtime).toContain(
      'JOVIE_ENV=staging pnpm --filter=@jovie/web exec tsx scripts/check-database-isolation.ts'
    );
    expect(runtime).toContain('--env PROD_DATABASE_HOST');
    expect(runtime).toContain('--env DATABASE_URL');
    expect(runtime?.indexOf('check-database-isolation.ts')).toBeLessThan(
      runtime?.indexOf('vercel-prebuilt-deploy.sh') ?? -1
    );
  });
});
