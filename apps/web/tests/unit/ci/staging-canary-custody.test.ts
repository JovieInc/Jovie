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
const job = workflow.jobs['preview-certification']!;
const step = (name: string) => job.steps.find(item => item.name === name)!;

describe('staging paid canary workflow custody', () => {
  it('binds OTP database resolution to existing staging custody before the guarded browser', () => {
    const walk = step(
      'Prove fresh signup through original TEST checkout and paid work'
    );
    expect(job.environment).toBe('Preview – jovie');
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

  it('materializes the complete current harness independently of an older served build', () => {
    const custody = job.steps[0];
    expect(custody).toBeDefined();
    expect(custody.with).toMatchObject({
      ref: '${{ github.sha }}',
      'persist-credentials': false,
    });
    expect(job.steps.indexOf(custody)).toBeLessThan(
      job.steps.indexOf(
        step('Prove fresh signup through original TEST checkout and paid work')
      )
    );
    expect(job.steps[0]?.with?.ref).toBe('${{ github.sha }}');
  });
});
