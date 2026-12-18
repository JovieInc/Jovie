import type { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPreviewDatabaseIsolationProof,
  fingerprintDatabaseTarget,
} from '../lib/startup/database-isolation-proof';
import { assertStagingDatabaseIsolation } from '../lib/startup/db-host-guard';
import {
  runVerifiedStagingRuntime,
  verifyStagingRuntime,
} from './verify-staging-runtime';

const origin = 'https://jovie-isolated123-jovie.vercel.app';
const appSha = 'a'.repeat(40);
const deploymentId = 'dpl_isolated123';
const env = {
  NODE_ENV: 'test' as const,
  BASE_URL: origin,
  PLAYWRIGHT_TEST_BASE_URL: origin,
  EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: origin,
  EXPECTED_VERCEL_ENVIRONMENT: 'preview',
  EXPECTED_COMMIT_SHA: appSha,
  PROD_CERT_DEPLOYMENT_ID: deploymentId,
  DATABASE_URL: 'postgresql://ep-isolated-pooler.example.test/neondb',
  PROD_DATABASE_HOST: 'ep-production.example.test',
  JOVIE_ENV: 'staging',
  VERCEL_ENV: 'preview',
  VERCEL_DEPLOYMENT_ID: deploymentId,
  CRON_SECRET: 'fixture-runtime-custody-key',
  PLAYWRIGHT_VERCEL_BYPASS_SECRET: 'fixture-bypass',
};
const build = { commitSha: appSha, deploymentId, environment: 'preview' };

afterEach(() => {
  vi.unstubAllEnvs();
  globalThis.__jovieStagingDatabaseBoot = undefined;
});

function network(
  options: {
    proof?: Record<string, unknown>;
    absent?: boolean;
    status?: number;
    redirect?: boolean;
    build?: Record<string, unknown>;
  } = {}
) {
  assertStagingDatabaseIsolation(env);
  const proof = {
    ...createPreviewDatabaseIsolationProof(build, env),
    ...options.proof,
  };
  const calls: { url: URL; headers: Headers; redirect?: RequestRedirect }[] =
    [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push({
      url,
      headers: new Headers(init?.headers),
      redirect: init?.redirect,
    });
    const isBuild = url.pathname === '/api/health/build-info';
    if (!isBuild && url.pathname !== '/api/health/db')
      throw new Error('Unexpected path');
    const body = isBuild
      ? { buildId: 'fixture-build', ...build, ...options.build }
      : {
          ok: true,
          details: options.absent ? {} : { previewIsolation: proof },
        };
    const headers = new Headers({ 'content-type': 'application/json' });
    if (isBuild)
      headers.set(
        'set-cookie',
        '__vercel_protection_bypass=fixture-cookie; Path=/; Secure; HttpOnly'
      );
    return Object.defineProperties(
      new Response(JSON.stringify(body), {
        status: isBuild ? 200 : (options.status ?? 200),
        headers,
      }),
      {
        url: {
          value:
            options.redirect && !isBuild ? 'https://attacker.test/' : url.href,
        },
        redirected: { value: Boolean(options.redirect && !isBuild) },
      }
    );
  };
  return { fetchImpl, calls };
}

describe('exact Preview runtime database attestation', () => {
  it('accepts the real server proof and sends health custody only to the exact immutable origin', async () => {
    const f = network();
    await expect(
      verifyStagingRuntime(env, f.fetchImpl)
    ).resolves.toBeUndefined();
    expect(
      f.calls.every(
        call => call.url.origin === origin && call.redirect === 'manual'
      )
    ).toBe(true);
    expect(
      f.calls
        .filter(call => call.headers.has('authorization'))
        .map(call => call.url.pathname)
    ).toEqual(['/api/health/db']);
    expect(f.calls.at(-1)?.headers.get('authorization')).toBe(
      `Bearer ${env.CRON_SECRET}`
    );
  });

  it.each([
    { absent: true },
    { proof: { startupChecked: false } },
    { proof: { checked: false } },
    { proof: { active: false } },
    { proof: { ok: false } },
    { proof: { appSha: 'b'.repeat(40) } },
    { proof: { deploymentId: 'dpl_other' } },
    { proof: { environment: 'production' } },
    { proof: { databaseTargetFingerprint: '0'.repeat(64) } },
    { status: 401 },
    { redirect: true },
    { build: { deploymentId: 'dpl_other' } },
  ])(
    'blocks absent, unexecuted, unauthenticated or differently bound proof: %j',
    async options => {
      const f = network(options);
      const delegate = vi.fn();
      const report = vi.fn();
      await expect(
        runVerifiedStagingRuntime(
          ['--', 'journey'],
          env,
          delegate as typeof spawnSync,
          isolated => verifyStagingRuntime(isolated, f.fetchImpl),
          report
        )
      ).resolves.toBe(78);
      expect(delegate).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledExactlyOnceWith(
        'Preview runtime database proof failed; no journey started.'
      );
      expect(JSON.stringify(report.mock.calls)).not.toContain(env.CRON_SECRET);
    }
  );

  it('does not mistake different isolated databases for the same target', async () => {
    const f = network();
    await expect(
      verifyStagingRuntime(
        { ...env, DATABASE_URL: 'postgresql://ep-other.example.test/neondb' },
        f.fetchImpl
      )
    ).rejects.toThrow('missing or mismatched');
  });

  it('normalizes direct/pooler spelling and excludes rotated credential text', () => {
    const secret = env.CRON_SECRET;
    const credential = ['fixture-user', 'fixture-password'].join(':');
    const url = `postgresql://${credential}@EP-ISOLATED.example.test:5432/neondb?sslmode=require`;
    expect(fingerprintDatabaseTarget(url, secret)).toBe(
      fingerprintDatabaseTarget(env.DATABASE_URL, secret)
    );
    expect(
      fingerprintDatabaseTarget(url.replace('/neondb', '/otherdb'), secret)
    ).not.toBe(fingerprintDatabaseTarget(env.DATABASE_URL, secret));
  });

  it('does not make a request without independent isolated custody', async () => {
    const fetchImpl = vi.fn();
    for (const changes of [
      { CRON_SECRET: '' },
      { PROD_DATABASE_HOST: '' },
      { DATABASE_URL: 'postgresql://ep-production.example.test/neondb' },
    ]) {
      await expect(
        verifyStagingRuntime({ ...env, ...changes }, fetchImpl)
      ).rejects.toThrow('exact isolated custody');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('runtime proof before delegate execution', () => {
  it('strips health/control-plane custody before the unchanged artifact/browser program', async () => {
    vi.stubEnv('AMBIENT_ONLY_CONTROL_SECRET', 'fixture-ambient-control');
    const run = vi.fn().mockReturnValue({ status: 0 });
    const report = vi.fn();
    const verify = vi.fn().mockResolvedValue(undefined);
    const source = {
      ...env,
      DOPPLER_TOKEN: 'fixture-doppler',
      STAGING_DOPPLER_TOKEN: 'fixture-stg',
      VERCEL_TOKEN: 'fixture-vercel',
      NEON_API_KEY: 'fixture-neon',
      DATABASE_URL_MAIN: 'fixture-prod-db',
      STRIPE_SECRET_KEY: 'fixture-existing-stripe',
      SYNTHETIC_PASSAGE_KEY: 'fixture-existing-passage',
    };
    await expect(
      runVerifiedStagingRuntime(
        ['--', 'node', 'guard.mjs', '--run', '--', 'journey'],
        source,
        run as typeof spawnSync,
        verify,
        report
      )
    ).resolves.toBe(0);
    expect(verify).toHaveBeenCalledExactlyOnceWith(source);
    const [program, args, options] = run.mock.calls[0] ?? [];
    expect(program).toBe('node');
    expect(args).toEqual(['guard.mjs', '--run', '--', 'journey']);
    expect(options.env.NODE_ENV).toBe(source.NODE_ENV);
    expect(options.env.AMBIENT_ONLY_CONTROL_SECRET).toBeUndefined();
    for (const key of [
      'CRON_SECRET',
      'DOPPLER_TOKEN',
      'STAGING_DOPPLER_TOKEN',
      'VERCEL_TOKEN',
      'NEON_API_KEY',
      'DATABASE_URL_MAIN',
    ])
      expect(options.env[key]).toBeUndefined();
    expect(options.env.STRIPE_SECRET_KEY).toBe(source.STRIPE_SECRET_KEY);
    expect(options.env.SYNTHETIC_PASSAGE_KEY).toBe(
      source.SYNTHETIC_PASSAGE_KEY
    );
    expect(report).not.toHaveBeenCalled();
  });

  it('never forwards or logs a rejected credential even if a dependency includes it in an error', async () => {
    const delegate = vi.fn();
    const report = vi.fn();
    await expect(
      runVerifiedStagingRuntime(
        ['--', 'journey'],
        env,
        delegate as typeof spawnSync,
        async () => {
          throw new Error(env.CRON_SECRET);
        },
        report
      )
    ).resolves.toBe(78);
    expect(delegate).not.toHaveBeenCalled();
    expect(JSON.stringify(report.mock.calls)).not.toContain(env.CRON_SECRET);
  });

  it('requires an explicit command and treats killed delegates as failure', async () => {
    const delegate = vi.fn().mockReturnValue({ status: null });
    const verify = vi.fn().mockResolvedValue(undefined);
    await expect(
      runVerifiedStagingRuntime(
        ['journey'],
        env,
        delegate as typeof spawnSync,
        verify
      )
    ).rejects.toThrow('explicit command');
    expect(delegate).not.toHaveBeenCalled();
    await expect(
      runVerifiedStagingRuntime(
        ['--', 'journey'],
        env,
        delegate as typeof spawnSync,
        verify
      )
    ).resolves.toBe(1);
  });
});

describe('staging alias runtime database attestation (JOV-16647)', () => {
  const alias = 'https://staging.jov.ie';
  const aliasEnv = {
    ...env,
    BASE_URL: alias,
    PLAYWRIGHT_TEST_BASE_URL: alias,
    EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: alias,
  };

  function aliasNetwork(
    options: { build?: Record<string, unknown>; status?: number } = {}
  ) {
    assertStagingDatabaseIsolation(env);
    const proof = createPreviewDatabaseIsolationProof(build, env);
    const calls: { url: URL; headers: Headers; redirect?: RequestRedirect }[] =
      [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      calls.push({
        url,
        headers: new Headers(init?.headers),
        redirect: init?.redirect,
      });
      const isBuild = url.pathname === '/api/health/build-info';
      const body = isBuild
        ? { buildId: 'fixture-build', ...build, ...options.build }
        : { ok: true, details: { previewIsolation: proof } };
      return Object.defineProperty(
        new Response(JSON.stringify(body), {
          status: isBuild ? 200 : (options.status ?? 200),
          headers: { 'content-type': 'application/json' },
        }),
        'url',
        { value: url.href }
      );
    };
    return { fetchImpl, calls };
  }

  it('proves the DB behind the alias without sending the Vercel bypass credential', async () => {
    const f = aliasNetwork();
    await expect(
      verifyStagingRuntime(aliasEnv, f.fetchImpl)
    ).resolves.toBeUndefined();
    expect(f.calls.map(call => call.url.href)).toEqual([
      `${alias}/api/health/build-info`,
      `${alias}/api/health/db`,
    ]);
    expect(f.calls.every(call => call.redirect === 'manual')).toBe(true);
    for (const call of f.calls) {
      expect(JSON.stringify([...call.headers])).not.toContain(
        env.PLAYWRIGHT_VERCEL_BYPASS_SECRET
      );
    }
    expect(f.calls[0]?.headers.has('authorization')).toBe(false);
    expect(f.calls[1]?.headers.get('authorization')).toBe(
      `Bearer ${env.CRON_SECRET}`
    );
  });

  it.each([
    { build: { deploymentId: 'dpl_other' } },
    { build: { commitSha: 'b'.repeat(40) } },
    { build: { environment: 'production' } },
    { status: 401 },
  ])(
    'fails closed when the alias serves another runtime: %j',
    async options => {
      const f = aliasNetwork(options);
      await expect(
        verifyStagingRuntime(aliasEnv, f.fetchImpl)
      ).rejects.toThrow();
    }
  );

  it('still refuses any other custom host', async () => {
    const fetchImpl = vi.fn();
    const other = 'https://jov.ie';
    await expect(
      verifyStagingRuntime(
        {
          ...aliasEnv,
          BASE_URL: other,
          PLAYWRIGHT_TEST_BASE_URL: other,
          EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: other,
        },
        fetchImpl
      )
    ).rejects.toThrow('exact isolated custody');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('canary reset bearer opt-in (JOV-16647)', () => {
  it('keeps only the reset bearer for the claim-checkout caller and strips the opt-in', async () => {
    const run = vi.fn().mockReturnValue({ status: 0 });
    const verify = vi.fn().mockResolvedValue(undefined);
    await expect(
      runVerifiedStagingRuntime(
        ['--', 'journey'],
        {
          ...env,
          STAGING_CANARY_KEEP_RESET_BEARER: '1',
          DOPPLER_TOKEN: 'fixture-doppler',
          STAGING_DOPPLER_TOKEN: 'fixture-stg',
        },
        run as typeof spawnSync,
        verify
      )
    ).resolves.toBe(0);
    const options = run.mock.calls[0]?.[2];
    expect(options.env.CRON_SECRET).toBe(env.CRON_SECRET);
    expect(options.env.STAGING_CANARY_KEEP_RESET_BEARER).toBeUndefined();
    expect(options.env.DOPPLER_TOKEN).toBeUndefined();
    expect(options.env.STAGING_DOPPLER_TOKEN).toBeUndefined();
  });
});
