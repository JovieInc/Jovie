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
const source = readCiWorkflowShellSource(
  resolve(
    import.meta.dirname,
    '../../../../../.github/workflows/postdeploy-probes.yml'
  )
);
const workflow = parseYaml(source) as {
  jobs: Record<string, { environment: string; steps: Step[] }>;
};
const job = workflow.jobs['auth-smoke']!;
const step = (name: string) => job.steps.find(item => item.name === name)!;

describe('staging paid canary workflow custody', () => {
  it('binds OTP database resolution to existing staging custody before the guarded browser', () => {
    const walk = step('Run canary claim checkout walk (JOV-9826)');
    expect(job.environment).toBe('Preview – jovie');
    expect(walk.env?.STAGING_DOPPLER_TOKEN).toBe(
      '${{ secrets.DOPPLER_TOKEN_STG }}'
    );
    expect(walk.run).toContain(
      'node --import tsx "$GITHUB_WORKSPACE/.canary-custody/apps/web/scripts/run-staging-canary.ts" --'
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

  it('materializes the complete custody helper independently of an older served build', () => {
    const custody = step('Materialize trusted staging canary custody');
    expect(custody).toBeDefined();
    expect(custody.uses).toBeUndefined();
    expect(custody.env).toEqual({
      TRUSTED_WORKFLOW_SHA: '${{ github.sha }}',
      GH_TOKEN: '${{ github.token }}',
    });
    expect(
      job.steps.filter(item => item.uses?.startsWith('actions/checkout@'))
    ).toHaveLength(1);
    expect(job.steps.indexOf(custody)).toBeLessThan(
      job.steps.indexOf(step('Run canary claim checkout walk (JOV-9826)'))
    );
    expect(job.steps[0]?.with).toMatchObject({
      ref: '${{ needs.resolve-target.outputs.commit_sha }}',
      'persist-credentials': false,
    });
  });
});
