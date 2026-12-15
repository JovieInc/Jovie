import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import {
  compareCanonicalShadow,
  probeCanonicalHost,
  readBrowserRequests,
} from '../canonical-host-shadow.mjs';
import { ALIAS_ROUTES } from '../public-profile-alias-graduation.mjs';

const EXPECTED_SHA = 'a'.repeat(40);
const CONTROLLER_WORKFLOW = readFileSync(
  new URL(
    '../../../.github/workflows/production-controller.yml',
    import.meta.url
  ),
  'utf8'
);

describe('canonical host shadow evidence', () => {
  const deploymentId = 'dpl_exact';
  const host = 'jov.ie';
  const origin = `https://${host}`;
  const expected = { sha: EXPECTED_SHA, deploymentId };

  function runProbe(overrides = {}) {
    const fetchImpl = vi.fn(async (url, options) => {
      expect(new URL(url).origin).toBe(origin);
      expect(options.redirect).toBe('manual');
      const path = url.slice(origin.length);
      if (overrides[path]) return overrides[path]();
      switch (path) {
        case '/api/health/build-info':
          return Response.json(
            {
              environment: 'production',
              deploymentId,
              commitSha: EXPECTED_SHA.slice(0, 7),
            },
            {
              headers: {
                'cache-control': 'private, no-store',
                'x-vercel-cache': 'MISS',
              },
            }
          );
        case '/dualipa/listen':
          return Response.redirect(`${origin}/dualipa?mode=listen`, 307);
        case '/dualipa?mode=listen':
          return new Response(
            `<link rel="canonical" href="${origin}/dualipa"><div data-testid="profile-primary-tab-listen"></div>`
          );
        case '/api/auth/callback/google?error=access_denied':
          return Response.redirect(
            `${origin}/api/auth/error?error=access_denied`,
            302
          );
        case '/testartist/tip/thank-you':
          return new Response(
            '<meta name="robots" content="noindex, nofollow"><h1 id="payment-status-title">Payment not verified</h1>'
          );
        default:
          throw new Error('unexpected request');
      }
    });
    const resolveDns = vi.fn(async () => true);
    return {
      fetchImpl,
      resolveDns,
      result: probeCanonicalHost({ ...expected, fetchImpl, resolveDns }),
    };
  }

  it('adds exactly six first-party HTTP attempts on a passing sample', async () => {
    const { fetchImpl, resolveDns, result } = runProbe();
    const probe = await result;
    expect(probe).toMatchObject({ status: 'pass', firstPartyRequests: 6 });
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    expect(resolveDns).toHaveBeenCalledExactlyOnceWith(host);
    expect(
      compareCanonicalShadow({
        probe,
        browserStatus: 'passed',
        canonicalRequests: 18616,
      })
    ).toEqual({
      comparison: 'agree',
      browserStatus: 'passed',
      traffic: {
        canonicalBrowserRequests: 18616,
        canonicalWithShadowRequests: 18622,
        shadowRequests: 6,
      },
    });
  });

  it.each([
    [
      'aliasRedirect',
      '/dualipa/listen',
      () => Response.redirect('https://other.example/dualipa?mode=listen', 307),
    ],
    [
      'semanticPage',
      '/dualipa?mode=listen',
      () => new Response(`<link rel="canonical" href="${origin}/dualipa">`),
    ],
    [
      'authCallback',
      '/api/auth/callback/google?error=access_denied',
      () => Response.redirect('https://staging.jov.ie/api/auth/error', 302),
    ],
    [
      'paymentReturnHost',
      '/testartist/tip/thank-you',
      () => Response.redirect('https://checkout.stripe.com/', 302),
    ],
  ])(
    'does not follow or accept a contradictory %s',
    async (check, path, response) => {
      const probe = await runProbe({ [path]: response }).result;
      expect(probe.status).toBe('fail');
      expect(probe.checks[check].status).toBe('fail');
      expect(probe.firstPartyRequests).toBe(6);
    }
  );

  it('refuses same-SHA deployment drift during the sample and cached identity', async () => {
    const identity = (id, cache) =>
      Response.json(
        {
          environment: 'production',
          deploymentId: id,
          commitSha: EXPECTED_SHA,
        },
        { headers: { 'cache-control': 'no-store', 'x-vercel-cache': cache } }
      );
    const retarget = vi
      .fn()
      .mockImplementationOnce(() => identity(deploymentId, 'MISS'))
      .mockImplementationOnce(() => identity('dpl_other', 'MISS'));
    const drift = await runProbe({ '/api/health/build-info': retarget }).result;
    expect(drift.checks.identityAfter.status).toBe('fail');
    expect(drift.status).toBe('fail');

    const cached = await runProbe({
      '/api/health/build-info': () => identity(deploymentId, 'HIT'),
    }).result;
    expect(cached).toMatchObject({ status: 'fail', firstPartyRequests: 1 });
  });

  it('does not turn transport errors or an unreported browser result into agreement', async () => {
    const probe = await runProbe({
      '/dualipa?mode=listen': () => {
        throw new Error('fixture transport failure');
      },
    }).result;
    expect(probe.status).toBe('unknown');
    const traffic = { canonicalRequests: null };
    expect(
      compareCanonicalShadow({ probe, browserStatus: 'passed', ...traffic })
        .comparison
    ).toBe('inconclusive');
    expect(
      compareCanonicalShadow({
        probe: await runProbe().result,
        browserStatus: '',
        ...traffic,
      }).comparison
    ).toBe('inconclusive');
    expect(
      compareCanonicalShadow({
        probe: await runProbe().result,
        browserStatus: 'warn',
        ...traffic,
      }).comparison
    ).toBe('disagree');
  });

  it('retains the canonical browser miss from run 48284671611 even if shadow HTTP passes', async () => {
    const canonicalRun = { usableAliasResultMs: 1095.9, budgetMs: 1000 };
    const comparison = compareCanonicalShadow({
      probe: await runProbe().result,
      browserStatus:
        canonicalRun.usableAliasResultMs > canonicalRun.budgetMs
          ? 'failed'
          : 'passed',
      canonicalRequests: null,
    });
    expect(comparison).toMatchObject({
      comparison: 'disagree',
      browserStatus: 'failed',
    });
  });

  it('pairs only complete traffic receipts for the expected deployment and host', () => {
    const text = JSON.stringify({
      schema: 'jovie.release-browser-traffic/v1',
      sha: EXPECTED_SHA,
      expectedDeploymentId: deploymentId,
      targetHost: host,
      runsPerRoute: 5,
      routeIds: ALIAS_ROUTES,
      hosts: {
        [host]: { requests: 18616 },
        'external.example': { requests: 3 },
      },
    });
    expect(readBrowserRequests(text, { ...expected, host })).toBe(18616);
    expect(
      readBrowserRequests(text, {
        ...expected,
        deploymentId: 'dpl_other',
        host,
      })
    ).toBeNull();
    expect(
      readBrowserRequests(text, { ...expected, host: 'external.example' })
    ).toBeNull();
    expect(
      readBrowserRequests(`${text}\n${text}`, { ...expected, host })
    ).toBeNull();
    expect(
      readBrowserRequests(text.replace('public-profile-tip', 'other-route'), {
        ...expected,
        host,
      })
    ).toBeNull();
  });

  it('keeps shadow evidence out of the browser gate verdict', () => {
    const { jobs } =
      /** @type {{ jobs: Record<string, { steps: Record<string, unknown>[], outputs: Record<string, string> }> }} */ (
        load(CONTROLLER_WORKFLOW)
      );
    const job = jobs['production-public-profile-alias-gate'];
    const browser = job.steps.find(step => step.id === 'alias-perf');
    const shadow = job.steps.find(
      step => step.run === 'node scripts/lib/canonical-host-shadow.mjs'
    );
    expect(job.steps.indexOf(shadow)).toBeGreaterThan(
      job.steps.indexOf(browser)
    );
    expect(browser['continue-on-error']).toBeUndefined();
    expect(shadow.if).toContain(
      "!cancelled() && steps.alias-perf.outcome != 'skipped'"
    );
    expect(shadow['continue-on-error']).toBeUndefined();
    expect(job.outputs.performance_status).toBe(
      '${{ steps.alias-perf.outputs.performance_status }}'
    );
    expect(Object.keys(shadow)).not.toContain('id');
    expect(shadow.env).toMatchObject({ CRON_SECRET: '', LINEAR_API_KEY: '' });
    expect(JSON.stringify(shadow)).not.toContain('secrets.');
  });

  it('warns on a receipt write failure without failing the gate step', () => {
    const file = fileURLToPath(
      new URL('../canonical-host-shadow.mjs', import.meta.url)
    );
    const result = spawnSync(process.execPath, [file], {
      encoding: 'utf8',
      env: {
        RUNNER_TEMP: file,
        EXPECTED_COMMIT_SHA: '',
        EXPECTED_PRODUCTION_DEPLOYMENT_ID: '',
      },
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('::warning::Unable to record the advisory');
  });
});
