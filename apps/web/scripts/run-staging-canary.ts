#!/usr/bin/env tsx

/** Bind staging OTP reads to its isolated database before the paid canary runs. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  evaluateStagingDbHostGuard,
  type GuardEnv,
  parseDatabaseHost,
} from '../lib/startup/db-host-guard';

class StagingCanaryBindingError extends Error {}

function requireStagingTarget(env: GuardEnv): void {
  const exactPreview =
    /^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/.test(
      env.BASE_URL ?? ''
    ) &&
    /^dpl_[A-Za-z0-9]+$/.test(env.PROD_CERT_DEPLOYMENT_ID ?? '') &&
    /^[1-9][0-9]*$/.test(env.PROD_CERT_STAGING_ARTIFACT_ID ?? '');
  if (
    (env.BASE_URL !== 'https://staging.jov.ie' && !exactPreview) ||
    env.PLAYWRIGHT_TEST_BASE_URL !== env.BASE_URL ||
    env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN !== env.BASE_URL ||
    env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    !/^[0-9a-f]{40}$/.test(env.EXPECTED_COMMIT_SHA ?? '')
  ) {
    throw new StagingCanaryBindingError(
      'Paid canary requires an exact staging preview target.'
    );
  }
}

/** Keep existing reset custody, but remove the production OTP connection. */
export function prepareStagingCanaryEnvironment(
  env: GuardEnv
): NodeJS.ProcessEnv {
  requireStagingTarget(env);
  const productionHost = parseDatabaseHost(env.DATABASE_URL);
  if (!productionHost) {
    throw new Error(
      'Paid canary requires an independent production DB reference.'
    );
  }
  if (!env.STAGING_DOPPLER_TOKEN) {
    throw new Error('Paid canary requires existing staging Doppler custody.');
  }
  const child: NodeJS.ProcessEnv = {
    ...env,
    NODE_ENV: 'test',
    DOPPLER_TOKEN: env.STAGING_DOPPLER_TOKEN,
    JOVIE_ENV: 'staging',
    PROD_DATABASE_HOST: productionHost,
  };
  for (const name of [
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_SECRETS',
    'DATABASE_URL',
    'DATABASE_URL_MAIN',
    'PROD_DATABASE_URL',
    'PROD_DATABASE_HOSTS',
    'STAGING_DOPPLER_TOKEN',
  ]) {
    delete child[name];
  }
  return child;
}

/** Reject absent, invalid or production-backed DB custody before any browser step. */
export function verifyStagingCanaryEnvironment(
  env: GuardEnv
): NodeJS.ProcessEnv {
  requireStagingTarget(env);
  const child: NodeJS.ProcessEnv = {
    ...env,
    NODE_ENV: 'test',
    JOVIE_ENV: 'staging',
  };
  const verdict = evaluateStagingDbHostGuard({ env: child });
  if (!verdict.active || !verdict.checked || !verdict.ok) {
    throw new StagingCanaryBindingError(
      'Paid canary staging database isolation is unverified.'
    );
  }
  for (const name of [
    'DOPPLER_TOKEN',
    'STAGING_DOPPLER_TOKEN',
    'DATABASE_URL_MAIN',
    'PROD_DATABASE_URL',
  ]) {
    delete child[name];
  }
  return child;
}

export function runStagingCanary(
  args: string[],
  env: GuardEnv = process.env,
  run: typeof spawnSync = spawnSync
): number {
  const isolated = args[0] === '--isolated';
  const [program, ...programArgs] = args.slice(isolated ? 2 : 1);
  if (args[isolated ? 1 : 0] !== '--' || !program) {
    throw new Error('Paid canary requires an explicit command.');
  }
  const childEnv = isolated
    ? verifyStagingCanaryEnvironment(env)
    : prepareStagingCanaryEnvironment(env);
  const invocation: [string, ...string[]] = isolated
    ? [
        'node',
        '--import',
        'tsx',
        fileURLToPath(new URL('./verify-staging-runtime.ts', import.meta.url)),
        '--',
        program,
        ...programArgs,
      ]
    : [
        'doppler',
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
        'DOPPLER_TOKEN',
        'node',
        '--import',
        'tsx',
        fileURLToPath(import.meta.url),
        '--isolated',
        '--',
        program,
        ...programArgs,
      ];
  const result = run(invocation[0], invocation.slice(1), {
    env: childEnv,
    stdio: 'inherit',
  });
  return result.status ?? 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exit(runStagingCanary(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Paid canary failed.'
    );
    process.exit(error instanceof StagingCanaryBindingError ? 78 : 1);
  }
}
