// @vitest-environment node
import type { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';
import {
  prepareStagingCanaryEnvironment,
  runStagingCanary,
} from '../../../scripts/run-staging-canary';

type Step = {
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
type Job = {
  needs: string[];
  environment: string;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  steps: Step[];
};
const loadJobs = (name: string) =>
  (
    parseYaml(
      readCiWorkflowShellSource(
        resolve(
          import.meta.dirname,
          `../../../../../.github/workflows/${name}.yml`
        )
      )
    ) as { jobs: Record<string, Job> }
  ).jobs;
const staging = loadJobs('staging-checkout-certification');
const preview = staging['preview-certification']!;
const previewTarget = staging['preview-certification-target']!;
const auth = loadJobs('postdeploy-probes')['auth-smoke']!;
const journey = preview.steps.find(step => step.id === 'preview-journey')!;
const productionUrl = 'postgresql://ep-production-pooler.example.test/db';
const stagingUrl = 'postgresql://ep-staging.example.test/db';
const origin = 'https://jovie-exact123-jovie.vercel.app';
const appSha = 'a'.repeat(40);
const harnessSha = 'b'.repeat(40);

/** Resolve the real step's bindings with inert fixtures, never runner secrets. */
function journeyEnvironment(runnerTemp: string) {
  const bindings: Record<string, string> = {
    '${{ needs.resolve-target.outputs.commit_sha }}': appSha,
    '${{ needs.preview-certification-target.outputs.origin }}': origin,
    '${{ needs.preview-certification-target.outputs.deployment_id }}':
      'dpl_exact123',
    '${{ needs.preview-certification-target.outputs.staging_artifact_id }}':
      '123',
    '${{ runner.temp }}': runnerTemp,
    '${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}': 'fixture-bypass',
    '${{ secrets.DOPPLER_TOKEN_PRD }}': 'fixture-production-token',
    '${{ secrets.DOPPLER_TOKEN_STG }}': 'fixture-staging-token',
    '${{ secrets.STRIPE_SECRET_KEY }}': 'fixture-stripe-key',
    '${{ secrets.STRIPE_WEBHOOK_SECRET }}': 'fixture-webhook-key',
    '${{ secrets.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY }}':
      'price_fixture',
  };
  const env = Object.fromEntries(
    Object.entries(journey.env ?? {}).map(([name, value]) => [
      name,
      value.replace(/\$\{\{[^}]+\}\}/gu, expression => {
        const binding = bindings[expression];
        if (binding === undefined)
          throw new Error(`Unreviewed workflow binding: ${expression}`);
        return binding;
      }),
    ])
  );
  return {
    ...env,
    DATABASE_URL: productionUrl,
    PROD_CERT_HARNESS_SHA: harnessSha,
    SYNTHETIC_PASSAGE_KEY: 'x'.repeat(43),
  };
}

describe('same-build Preview harness custody', () => {
  let runnerTemp: string;

  beforeEach(() => {
    runnerTemp = mkdtempSync(join(tmpdir(), 'jovie-custody-'));
  });

  afterEach(() => {
    rmSync(runnerTemp, { recursive: true, force: true });
  });

  it('keeps one credential-free checkout per job with distinct app and harness identities', () => {
    for (const [job, ref] of [
      [auth, '${{ needs.resolve-target.outputs.commit_sha }}'],
      [preview, '${{ github.sha }}'],
    ] as const) {
      const checkouts = job.steps.filter(step =>
        step.uses?.startsWith('actions/checkout@')
      );
      expect(checkouts).toHaveLength(1);
      expect(job.steps[0]).toBe(checkouts[0]);
      expect(checkouts[0]?.with).toEqual({
        ref,
        'fetch-depth': 1,
        'persist-credentials': false,
      });
      const identity = job.steps.find(step => step.id === 'harness-identity');
      expect(identity?.run).toContain(
        'PROD_CERT_HARNESS_SHA=$(git rev-parse HEAD)'
      );
    }
    expect(preview.needs).toEqual([
      'resolve-target',
      'preview-certification-target',
      'verify-staging-alias-for-checkout',
    ]);
    expect(preview.environment).toBe('Preview – jovie');
    expect(preview.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(auth.steps.some(step => step.id === 'preview-journey')).toBe(false);
  });

  it('resolves the exact Preview before passing the full current harness through the isolation and artifact guards', () => {
    const target = previewTarget.steps.find(
      step => step.id === 'preview-target'
    )!;
    expect(target.run).toBe('node scripts/lib/prod-cert-preview-target.mjs');
    expect(target.env?.EXPECTED_COMMIT_SHA).toBe(
      '${{ needs.resolve-target.outputs.commit_sha }}'
    );
    expect(previewTarget.needs).toEqual(['resolve-target']);
    expect(previewTarget.environment).toBe(preview.environment);
    expect(journey.env?.PROD_CERT_DEPLOYMENT_ID).toBe(
      '${{ needs.preview-certification-target.outputs.deployment_id }}'
    );
    expect(journey.run).toContain(
      '--only-secrets=DATABASE_URL,CRON_SECRET --no-fallback -- env -u DOPPLER_TOKEN'
    );
    expect(journey.run).toContain(
      'node --import tsx "$GITHUB_WORKSPACE/apps/web/scripts/run-staging-canary.ts" --'
    );
    expect(journey.run).toMatch(
      /run-staging-canary\.ts[\s\S]*guard-playwright-artifacts\.mjs[\s\S]*playwright test tests\/e2e\/golden-path\.spec\.ts/u
    );
    expect(journey.run).toContain('--retries=0');
    expect(journey.env?.GH_TOKEN).toBeUndefined();
    expect(preview.env?.DOPPLER_TOKEN).toBeUndefined();
    expect(preview.env?.STAGING_DOPPLER_TOKEN).toBeUndefined();
  });

  it('discards the production connection before loading the isolated staging DB and OTP key', () => {
    const env = {
      ...journeyEnvironment(runnerTemp),
      BETTER_AUTH_SECRET: 'discard',
      BETTER_AUTH_SECRETS: 'discard',
    };
    const run = vi.fn().mockReturnValue({ status: 0 });
    expect(
      runStagingCanary(
        ['--', 'node', 'guard.mjs'],
        env,
        run as typeof spawnSync
      )
    ).toBe(0);
    const [program, args, options] = run.mock.calls[0]!;
    expect(program).toBe('doppler');
    expect(args.slice(0, 10)).toEqual([
      'run',
      '--project',
      'jovie-web',
      '--config',
      'stg',
      '--only-secrets=DATABASE_URL,BETTER_AUTH_SECRET',
      '--no-fallback',
      '--',
      'env',
      '-u',
    ]);
    expect(options.env.DOPPLER_TOKEN).toBe('fixture-staging-token');
    expect(options.env.PROD_DATABASE_HOST).toBe('ep-production.example.test');
    expect(options.env.DATABASE_URL).toBeUndefined();
    expect(options.env.BETTER_AUTH_SECRET).toBeUndefined();
    expect(options.env.BETTER_AUTH_SECRETS).toBeUndefined();
    expect(options.env.STAGING_DOPPLER_TOKEN).toBeUndefined();
    expect(env.DATABASE_URL).toBe(productionUrl);
  });

  it('starts runtime attestation with verified Preview identity and no Doppler credentials', () => {
    const source = journeyEnvironment(runnerTemp);
    const env = {
      ...prepareStagingCanaryEnvironment(source),
      DATABASE_URL: stagingUrl,
    };
    const run = vi.fn().mockReturnValue({ status: 0 });
    expect(
      runStagingCanary(
        ['--isolated', '--', 'node', 'guard.mjs'],
        env,
        run as typeof spawnSync
      )
    ).toBe(0);
    const [program, args, options] = run.mock.calls[0]!;
    expect(program).toBe('node');
    expect(args).toEqual([
      '--import',
      'tsx',
      expect.stringContaining('scripts/verify-staging-runtime.ts'),
      '--',
      'node',
      'guard.mjs',
    ]);
    expect(options.env).toMatchObject({
      BASE_URL: origin,
      EXPECTED_COMMIT_SHA: appSha,
      PROD_CERT_HARNESS_SHA: harnessSha,
      PROD_CERT_DEPLOYMENT_ID: 'dpl_exact123',
      PROD_CERT_STAGING_ARTIFACT_ID: '123',
      PROD_CERT_STEPS_FILE: resolve(
        runnerTemp,
        'prod-cert-preview-steps.jsonl'
      ),
      EXPECTED_VERCEL_ENVIRONMENT: 'preview',
      DATABASE_URL: stagingUrl,
      SYNTHETIC_PASSAGE_KEY: source.SYNTHETIC_PASSAGE_KEY,
    });
    expect(options.env.DOPPLER_TOKEN).toBeUndefined();
    expect(options.env.STAGING_DOPPLER_TOKEN).toBeUndefined();
    expect(JSON.stringify(options.env)).not.toContain(productionUrl);
  });

  it.each([
    undefined,
    productionUrl,
    'postgresql://ep-production.example.test/db',
  ])(
    'refuses unresolved or production-backed custody before the browser: %s',
    DATABASE_URL => {
      const run = vi.fn();
      expect(() =>
        runStagingCanary(
          ['--isolated', '--', 'node', 'guard.mjs'],
          {
            ...prepareStagingCanaryEnvironment(journeyEnvironment(runnerTemp)),
            DATABASE_URL,
          },
          run as typeof spawnSync
        )
      ).toThrow('database isolation is unverified');
      expect(run).not.toHaveBeenCalled();
    }
  );
});
