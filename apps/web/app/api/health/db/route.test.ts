import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authorized: true,
  environment: 'preview',
  databaseUrl: 'postgresql://ep-isolated-pooler.example.test/neondb',
}));
const appSha = 'a'.repeat(40);
vi.mock('@/lib/rate-limit', () => ({
  healthLimiter: { limit: async () => ({ success: true }) },
  createRateLimitHeaders: () => ({}),
  getClientIP: () => '127.0.0.1',
}));
vi.mock('@/lib/db', () => ({
  checkDbHealth: async () => ({ healthy: true, details: {} }),
  getDbConfig: () => ({}),
  dbCircuitBreaker: { getStats: () => ({}) },
  getPoolMetrics: () => ({}),
}));
vi.mock('@/lib/env-server', () => ({
  env: {
    get DATABASE_URL() {
      return state.databaseUrl;
    },
    get VERCEL_ENV() {
      return state.environment;
    },
  },
}));
vi.mock('@/lib/startup/environment-validator', () => ({
  validateDatabaseEnvironment: () => ({ valid: true }),
}));
vi.mock('@/lib/health/detail-access', () => ({
  canReadHealthDetail: async () => state.authorized,
  HEALTH_DETAIL_HEADERS: { 'Cache-Control': 'private, no-store' },
  publicHealthLiveness: (healthy: boolean) => NextResponse.json({ healthy }),
}));
vi.mock('@/lib/observability/build-info', () => ({
  getDeployedBuildInfo: async () => ({
    commitSha: 'a'.repeat(40),
    deploymentId: 'dpl_isolated',
    environment: state.environment,
  }),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/error-tracking', () => ({ captureWarning: vi.fn() }));

async function readDetail() {
  const { GET } = await import('./route');
  const response = await GET(
    new Request('https://jovie-isolated-jovie.vercel.app/api/health/db')
  );
  return { response, body: await response.json() };
}
async function boot() {
  const { assertStagingDatabaseIsolation } = await import(
    '@/lib/startup/db-host-guard'
  );
  assertStagingDatabaseIsolation(process.env);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('authenticated Preview runtime database proof', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('__jovieStagingDatabaseBoot', undefined);
    state.authorized = true;
    state.environment = 'preview';
    state.databaseUrl = 'postgresql://ep-isolated-pooler.example.test/neondb';
    vi.stubEnv('DATABASE_URL', state.databaseUrl);
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_isolated');
    vi.stubEnv('PROD_DATABASE_HOST', 'ep-production.example.test');
    vi.stubEnv('PROD_DATABASE_HOSTS', '');
    vi.stubEnv('CRON_SECRET', 'fixture-runtime-attestation-key');
  });

  it('binds an actually checked startup to the same runtime target across module instances', async () => {
    await boot();
    vi.resetModules();
    const { body, response } = await readDetail();
    expect(body.details.previewIsolation).toMatchObject({
      schema: 'jovie.preview-db-isolation/v1',
      appSha,
      deploymentId: 'dpl_isolated',
      environment: 'preview',
      active: true,
      checked: true,
      ok: true,
      startupChecked: true,
      databaseTargetFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(JSON.stringify(body.details.previewIsolation)).not.toContain(
      'ep-isolated'
    );
    expect(JSON.stringify(body.details.previewIsolation)).not.toContain(
      'fixture-runtime'
    );
  });

  it('does not recompute an unobserved startup into green proof', async () => {
    const { body } = await readDetail();
    expect(body.details.previewIsolation).toMatchObject({
      ok: false,
      startupChecked: false,
      databaseTargetFingerprint: null,
    });
  });

  it('rejects a runtime target changed after the actual startup check', async () => {
    await boot();
    state.databaseUrl = 'postgresql://ep-other.example.test/neondb';
    vi.stubEnv('DATABASE_URL', state.databaseUrl);
    const { body } = await readDetail();
    expect(body.details.previewIsolation).toMatchObject({
      ok: false,
      databaseTargetFingerprint: null,
    });
  });

  it('does not claim a checked startup when the independent production reference was absent', async () => {
    vi.stubEnv('PROD_DATABASE_HOST', '');
    const warning = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    await boot();
    warning.mockRestore();
    vi.stubEnv('PROD_DATABASE_HOST', 'ep-production.example.test');
    const { body } = await readDetail();
    expect(body.details.previewIsolation).toMatchObject({
      ok: false,
      startupChecked: false,
      databaseTargetFingerprint: null,
    });
  });

  it('keeps the proof out of anonymous and production responses', async () => {
    await boot();
    state.authorized = false;
    expect((await readDetail()).body).toEqual({ healthy: true });
    state.authorized = true;
    state.environment = 'production';
    expect((await readDetail()).body.details.previewIsolation).toBeUndefined();
  });
});
