import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/startup/db-host-guard', () => ({
  assertStagingDatabaseIsolation: vi.fn(),
}));
vi.mock('@/lib/music-resolver/musicfetch-gate', () => ({
  musicResolverCutoverReceipt: () => ({}),
}));
vi.mock('@/lib/observability/agnost', () => ({
  initAgnostTelemetry: vi.fn(),
}));

/**
 * JOV-12766: the shipped-fix deploy-time stamp moved off the public
 * /api/health/build-info request path (a monitor-read receipt must not touch
 * the database) onto the server boot hook. On Vercel a lambda boots only when
 * the new deployment first serves traffic, so boot is the release event; the
 * stamp itself is idempotent (setIfAbsent).
 *
 * The boot hook no longer fires the stamp: inverting it (a POST per instance
 * boot) cold-started the stamp function once per production boot, which
 * cold-started another stamp POST — 8,623 stamp requests and equal database
 * writes on 2026-12-09. /api/cron/frequent owns the stamp now, and
 * instrumentation.ts must never import the recovery chain: it is bundled into
 * every serverless function, and tracing the database dependency graph there
 * pushed auth/ios/complete past Vercel's 250 MB uncompressed-function-size
 * limit.
 */
describe('instrumentation boot: shipped-fix deploy stamp (JOV-12766)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubEnv('CI', 'true');
    vi.stubEnv('NODE_ENV', 'test');
  });

  it('never fires the stamp from a production nodejs boot', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');

    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);

    const { register } = await import('@/instrumentation');
    await register();

    // Flush the fire-and-forget boot chain before asserting.
    await new Promise(resolvePromise => setTimeout(resolvePromise, 0));
    await new Promise(resolvePromise => setTimeout(resolvePromise, 0));
    for (const [url] of fetchMock.mock.calls as unknown as [string][]) {
      expect(url).not.toContain('fix-deploy-stamp');
    }
  });

  it('does not stamp outside production (preview/dev/CI boots)', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('CRON_SECRET', 'test-cron-secret');

    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);

    const { register } = await import('@/instrumentation');
    await register();
    // Flush the fire-and-forget boot chain before asserting.
    await new Promise(resolvePromise => setTimeout(resolvePromise, 0));
    await new Promise(resolvePromise => setTimeout(resolvePromise, 0));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('instrumentation source contract: boot stays import-clean (JOV-12766)', () => {
  it('reaches the deploy stamp by fetch, never by importing the recovery/db chain', () => {
    const source = readFileSync(
      resolve(__dirname, '../../instrumentation.ts'),
      'utf8'
    );

    // The stamp is fired from the frequent cron, never from the boot hook:
    // a per-instance boot fetch cold-started the stamp function once per
    // production lambda boot (JOV-12766 cost regression, 8,623 requests/day).
    expect(source).not.toContain('/api/internal/ovie/fix-deploy-stamp');
    expect(source).not.toMatch(/fix-deploy-stamp/);
    // instrumentation must not trace the database dependency graph
    // into every serverless function (Vercel 250 MB uncompressed limit).
    expect(source).not.toMatch(/['"]@\/lib\/recovery\/probes\.server['"]/);
    expect(source).not.toMatch(/['"]@\/lib\/db['"]/);
    expect(source).not.toMatch(/['"]@\/lib\/db\//);
  });

  it('fires the shipped-fix deploy stamp from the frequent cron', () => {
    const cronSource = readFileSync(
      resolve(__dirname, '../../app/api/cron/frequent/route.ts'),
      'utf8'
    );
    const jobSource = readFileSync(
      resolve(__dirname, '../../lib/recovery/shipped-fix-stamp-cron.server.ts'),
      'utf8'
    );

    expect(cronSource).toContain(
      "import { shippedFixDeployStampCronJob } from '@/lib/recovery/shipped-fix-stamp-cron.server'"
    );
    expect(cronSource).toContain(
      'results.shippedFixDeployStamp = await shippedFixDeployStampCronJob(runSubJob);'
    );
    expect(jobSource).toContain('await recordShippedFixDeploys()');
  });
});
