import type { spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import {
  prepareStagingCanaryEnvironment,
  runStagingCanary,
  verifyStagingCanaryEnvironment,
} from '../../../scripts/run-staging-canary';

const productionUrl = 'postgresql://ep-production-pooler.example.test/db';
const stagingUrl = 'postgresql://ep-staging.example.test/db';
const target = {
  BASE_URL: 'https://staging.jov.ie',
  PLAYWRIGHT_TEST_BASE_URL: 'https://staging.jov.ie',
  EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: 'https://staging.jov.ie',
  EXPECTED_VERCEL_ENVIRONMENT: 'preview',
  EXPECTED_COMMIT_SHA: 'a'.repeat(40),
};
const source = {
  ...target,
  DATABASE_URL: productionUrl,
  DOPPLER_TOKEN: 'fixture-production-token',
  STAGING_DOPPLER_TOKEN: 'fixture-staging-token',
  CRON_SECRET: 'fixture-existing-preview-reset-secret',
  SYNTHETIC_PASSAGE_KEY: 'fixture-existing-preview-passage-key',
};

describe('staging canary credential boundary', () => {
  it('admits an immutable Preview selected from an authenticated staging receipt', () => {
    const origin = 'https://jovie-exact123-jovie.vercel.app';
    const prepared = prepareStagingCanaryEnvironment({
      ...source,
      BASE_URL: origin,
      PLAYWRIGHT_TEST_BASE_URL: origin,
      EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: origin,
      PROD_CERT_DEPLOYMENT_ID: 'dpl_exact123',
      PROD_CERT_STAGING_ARTIFACT_ID: '123',
    });
    expect(prepared.BASE_URL).toBe(origin);
    expect(prepared.DATABASE_URL).toBeUndefined();
    expect(prepared.PROD_DATABASE_HOST).toBe('ep-production.example.test');
  });

  it.each([
    { PROD_CERT_DEPLOYMENT_ID: '' },
    { PROD_CERT_STAGING_ARTIFACT_ID: '' },
    { BASE_URL: 'https://jovie-exact123-jovie.vercel.app.attacker.test' },
  ])(
    'does not load staging credentials for an unbound Preview: %j',
    changed => {
      const origin = 'https://jovie-exact123-jovie.vercel.app';
      expect(() =>
        prepareStagingCanaryEnvironment({
          ...source,
          BASE_URL: origin,
          PLAYWRIGHT_TEST_BASE_URL: origin,
          EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: origin,
          PROD_CERT_DEPLOYMENT_ID: 'dpl_exact123',
          PROD_CERT_STAGING_ARTIFACT_ID: '123',
          ...changed,
        })
      ).toThrow('exact staging preview target');
    }
  );

  it('retains reset custody while discarding production DB credentials before stg resolution', () => {
    const prepared = prepareStagingCanaryEnvironment({
      ...source,
      DATABASE_URL_MAIN: productionUrl,
      PROD_DATABASE_URL: productionUrl,
      PROD_DATABASE_HOST: 'untrusted-override.example.test',
      PROD_DATABASE_HOSTS: 'untrusted-list.example.test',
    });
    expect(prepared).toMatchObject({
      NODE_ENV: 'test',
      DOPPLER_TOKEN: source.STAGING_DOPPLER_TOKEN,
      CRON_SECRET: source.CRON_SECRET,
      SYNTHETIC_PASSAGE_KEY: source.SYNTHETIC_PASSAGE_KEY,
      JOVIE_ENV: 'staging',
      PROD_DATABASE_HOST: 'ep-production.example.test',
    });
    for (const name of [
      'DATABASE_URL',
      'DATABASE_URL_MAIN',
      'PROD_DATABASE_URL',
      'PROD_DATABASE_HOSTS',
      'STAGING_DOPPLER_TOKEN',
    ])
      expect(prepared[name]).toBeUndefined();
    expect(source.DATABASE_URL).toBe(productionUrl);
  });

  it.each(['', 'not-a-url', 'https://example.test/db'])(
    'rejects an invalid independent production reference: %s',
    DATABASE_URL => {
      expect(() =>
        prepareStagingCanaryEnvironment({ ...source, DATABASE_URL })
      ).toThrow('independent production DB reference');
    }
  );

  it('fails before any external call when staging custody is absent', () => {
    const run = vi.fn();
    expect(() =>
      runStagingCanary(
        ['--', 'node', 'walk.mjs'],
        {
          ...source,
          STAGING_DOPPLER_TOKEN: '',
        },
        run as typeof spawnSync
      )
    ).toThrow('staging Doppler custody');
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    { BASE_URL: 'https://jov.ie' },
    { PLAYWRIGHT_TEST_BASE_URL: 'https://jov.ie' },
    { EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: 'https://jov.ie' },
    { EXPECTED_VERCEL_ENVIRONMENT: 'production' },
    { EXPECTED_COMMIT_SHA: 'main' },
  ])('rejects a mismatched target before loading credentials: %j', changed => {
    const run = vi.fn();
    expect(() =>
      runStagingCanary(
        ['--', 'node', 'walk.mjs'],
        {
          ...source,
          ...changed,
        },
        run as typeof spawnSync
      )
    ).toThrow('exact staging preview target');
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    '',
    'not-a-url',
    productionUrl,
    'postgresql://ep-production.example.test/db',
  ])('refuses an unresolved or production-backed OTP DB: %s', DATABASE_URL => {
    const run = vi.fn();
    expect(() =>
      runStagingCanary(
        ['--isolated', '--', 'node', 'walk.mjs'],
        {
          ...prepareStagingCanaryEnvironment(source),
          DATABASE_URL,
        },
        run as typeof spawnSync
      )
    ).toThrow('database isolation is unverified');
    expect(run).not.toHaveBeenCalled();
  });

  it('does not accept a staging URL without an independent reference', () => {
    expect(() =>
      verifyStagingCanaryEnvironment({
        ...target,
        DATABASE_URL: stagingUrl,
      })
    ).toThrow('database isolation is unverified');
  });

  it('loads only the existing stg database with no production credential fallback', () => {
    const run = vi.fn().mockReturnValue({ status: 7 });
    expect(
      runStagingCanary(
        ['--', 'node', 'walk.mjs'],
        source,
        run as typeof spawnSync
      )
    ).toBe(7);
    const [program, args, options] = run.mock.calls[0]!;
    expect(program).toBe('doppler');
    expect(args).toEqual([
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
      expect.stringContaining('scripts/run-staging-canary.ts'),
      '--isolated',
      '--',
      'node',
      'walk.mjs',
    ]);
    expect(options.env.DATABASE_URL).toBeUndefined();
    expect(options.env.DOPPLER_TOKEN).toBe(source.STAGING_DOPPLER_TOKEN);
  });

  it('starts the browser only with the verified staging DB and no provider token', () => {
    const run = vi.fn().mockReturnValue({ status: 0 });
    expect(
      runStagingCanary(
        ['--isolated', '--', 'node', 'walk.mjs'],
        {
          ...prepareStagingCanaryEnvironment(source),
          DATABASE_URL: stagingUrl,
        },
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
      'walk.mjs',
    ]);
    expect(options.env.DATABASE_URL).toBe(stagingUrl);
    expect(options.env.NODE_ENV).toBe('test');
    expect(options.env.DOPPLER_TOKEN).toBeUndefined();
    expect(options.env.CRON_SECRET).toBe(source.CRON_SECRET);
  });

  it('treats process termination as failure and requires a command', () => {
    const run = vi.fn().mockReturnValue({ status: null });
    expect(
      runStagingCanary(['--', 'node'], source, run as typeof spawnSync)
    ).toBe(1);
    expect(() =>
      runStagingCanary(['node'], source, run as typeof spawnSync)
    ).toThrow('explicit command');
    expect(() =>
      runStagingCanary(['--'], source, run as typeof spawnSync)
    ).toThrow('explicit command');
  });
});
