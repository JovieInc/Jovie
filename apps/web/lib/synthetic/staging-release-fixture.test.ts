import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { assertStagingReleaseFixtureDatabase } from './staging-release-fixture';

const staging = {
  JOVIE_ENV: 'staging',
  DATABASE_URL: 'postgresql://ep-staging-pooler.example.test/neondb',
  PROD_DATABASE_HOST: 'ep-production.example.test',
};

describe('staging release fixture database boundary', () => {
  it('permits only explicit staging with a checked independent host', () => {
    expect(() => assertStagingReleaseFixtureDatabase(staging)).not.toThrow();
  });

  it.each([
    { JOVIE_ENV: undefined },
    { JOVIE_ENV: 'production' },
    { VERCEL_ENV: 'production' },
    { DATABASE_URL: '' },
    { DATABASE_URL: 'malformed' },
    { PROD_DATABASE_HOST: undefined },
    { PROD_DATABASE_HOST: 'ep-staging.example.test' },
    { PROD_DATABASE_HOST: 'ep-staging-pooler.example.test' },
  ])('refuses ambiguous or production targets %j', override => {
    expect(() =>
      assertStagingReleaseFixtureDatabase({ ...staging, ...override })
    ).toThrow();
  });

  it('CLI refuses production before loading the DB client', () => {
    let stderr = '';
    try {
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'scripts/staging-release-fixture-reconcile.ts',
          '--apply',
        ],
        {
          env: {
            PATH: process.env.PATH,
            NODE_ENV: 'test',
            JOVIE_ENV: 'production',
            DATABASE_URL: 'invalid-connection-that-must-never-be-opened',
          },
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 15_000,
        }
      );
    } catch (error) {
      stderr = (error as { stderr?: string }).stderr ?? '';
    }
    expect(stderr).toContain(
      'Staging fixture requires an explicit staging environment.'
    );
    expect(stderr).not.toContain(
      'invalid-connection-that-must-never-be-opened'
    );
  });
});
