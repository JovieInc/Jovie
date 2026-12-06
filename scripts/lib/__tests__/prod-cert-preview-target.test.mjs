// ci-lane: script-contract-vitest group=postdeploy-probes-workflow
import { describe, expect, it } from 'vitest';
import {
  resolveCertificationPreview,
  verifyCertificationPreview,
} from '../prod-cert-preview-target.mjs';

const repository = 'JovieInc/Jovie';
const sha = 'a'.repeat(40);
const origin = 'https://jovie-exact123-jovie.vercel.app';
const target = { appSha: sha, deploymentId: 'dpl_preview123', origin };
const testPrice = 'price_approvedTest';

function fixture() {
  const stage = {
    id: 20,
    run_attempt: 1,
    workflow_id: 31,
    head_sha: sha,
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    repository: { id: 10, full_name: repository },
    head_repository: { id: 10, full_name: repository },
  };
  const completion = {
    schema: 'jovie-staging-completion/v1',
    terminal: true,
    repository,
    sha,
    outcome: 'deployed',
    sourceCiRunId: '19',
    sourceCiRunAttempt: '1',
    controllerRunId: '20',
    controllerRunAttempt: '1',
  };
  const receipt = {
    ...completion,
    schema: 'jovie-staging-deployment/v1',
    state: 'current',
    deploymentId: target.deploymentId,
    deploymentUrl: origin,
    alias: 'staging.jov.ie',
    environment: 'preview',
    exactIdentity: 'passed',
    routeSmoke: 'passed',
    privacy: 'robots-block-all-and-http-noindex',
  };
  const artifacts = ['staging-completion-1', `staging-deployment-${sha}`].map(
    (name, index) => ({
      id: index + 101,
      name,
      expired: false,
      workflow_run: {
        id: 20,
        head_sha: sha,
        repository_id: 10,
        head_repository_id: 10,
      },
    })
  );
  const routes = {
    [`repos/${repository}/actions/artifacts?name=staging-deployment-${sha}&per_page=100`]:
      {
        total_count: 1,
        artifacts: [artifacts[1]],
      },
    [`repos/${repository}/actions/runs/20`]: stage,
    [`repos/${repository}/actions/runs/20/attempts/1`]: stage,
    [`repos/${repository}/actions/workflows/staging-controller.yml`]: {
      id: 31,
      name: 'Staging Controller',
      path: stage.path,
      state: 'active',
    },
    [`repos/${repository}/actions/runs/20/artifacts?per_page=100`]: {
      total_count: 2,
      artifacts,
    },
    [`repos/${repository}/actions/runs/19/attempts/1`]: {
      ...stage,
      id: 19,
      workflow_id: 30,
      path: '.github/workflows/ci.yml',
      event: 'push',
    },
    [`repos/${repository}/actions/runs/20/attempts/1/jobs?per_page=100`]: {
      total_count: 1,
      jobs: [
        {
          id: 50,
          run_id: 20,
          run_attempt: 1,
          head_sha: sha,
          head_branch: 'main',
          name: 'staging-release / Preserve exact staging deployment receipt',
          status: 'completed',
          conclusion: 'success',
        },
      ],
    },
  };
  const reads = [];
  return {
    receipt,
    stage,
    routes,
    reads,
    input: {
      repository,
      expectedSha: sha,
      api: route => {
        reads.push(route);
        if (!(route in routes)) throw new Error(`Unexpected API: ${route}`);
        return routes[route];
      },
      readArtifact: (id, name) => {
        expect(name).toBe(
          id === 101
            ? 'staging-completion.json'
            : 'staging-deployment-receipt.json'
        );
        return id === 101 ? completion : receipt;
      },
    },
  };
}

describe('same-build certification Preview selection', () => {
  it('authenticates the exact staging release without using the mutable alias', () => {
    const f = fixture();
    expect(resolveCertificationPreview(f.input)).toEqual({
      ...target,
      stagingArtifactId: '102',
    });
    expect(f.reads.some(route => route.includes('/attempts/1/jobs?'))).toBe(
      true
    );
    expect(
      f.reads.some(route => route.includes('/actions/runs/19/attempts/1'))
    ).toBe(true);
  });

  it.each([
    { sha: 'b'.repeat(40) },
    { environment: 'production' },
    { deploymentUrl: 'https://staging.jov.ie' },
    { deploymentUrl: 'https://jovie-exact123-jovie.vercel.app.attacker.test' },
    { exactIdentity: 'failed' },
    { routeSmoke: 'failed' },
  ])('rejects unbound or unverified release evidence: %j', changed => {
    const f = fixture();
    Object.assign(f.receipt, changed);
    expect(() => resolveCertificationPreview(f.input)).toThrow();
  });

  it('does not substitute a failed staging producer', () => {
    const f = fixture();
    f.stage.conclusion = 'failure';
    expect(() => resolveCertificationPreview(f.input)).toThrow(
      'No authenticated staging Preview'
    );
  });

  it('rejects incomplete artifact listings', () => {
    const f = fixture();
    f.routes[
      `repos/${repository}/actions/artifacts?name=staging-deployment-${sha}&per_page=100`
    ].total_count = 2;
    expect(() => resolveCertificationPreview(f.input)).toThrow('Incomplete');
  });
});

function previewFetch({
  identity = {},
  chunk = 'const key="pk_test_fixture";',
  price = testPrice,
  redirect = false,
} = {}) {
  const calls = [];
  /** @type {typeof fetch} */
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url instanceof Request ? url.url : url);
    calls.push({ url: parsed, options });
    let body;
    const headers = new Headers({ 'content-type': 'application/json' });
    if (parsed.pathname === '/api/health/build-info') {
      body = JSON.stringify({
        buildId: 'build-fixture',
        commitSha: sha,
        deploymentId: target.deploymentId,
        environment: 'preview',
        deployedAt: Date.parse('2026-11-30T01:00:00Z'),
        ...identity,
      });
      headers.set(
        'set-cookie',
        '__vercel_protection_bypass=fixture-cookie; Path=/; Secure; HttpOnly'
      );
    } else if (parsed.pathname === '/')
      body = '<script src="/_next/static/app.js"></script>';
    else if (parsed.pathname === '/_next/static/app.js') body = chunk;
    else if (parsed.pathname === '/api/stripe/pricing-options')
      body = JSON.stringify({ pricingOptions: [{ priceId: price }] });
    else throw new Error('Unexpected path');
    const response = new Response(body, { status: 200, headers });
    return Object.defineProperties(response, {
      redirected: { value: redirect },
      url: { value: redirect ? 'https://attacker.test/' : parsed.href },
    });
  };
  return { calls, fetchImpl };
}

describe('exact Preview TEST surface guard', () => {
  it('binds app SHA, deployment, Preview environment and approved TEST pricing before any browser', async () => {
    const f = previewFetch();
    await expect(
      verifyCertificationPreview({
        target,
        testPrice,
        bypassSecret: 'fixture-bypass',
        fetchImpl: f.fetchImpl,
      })
    ).resolves.toEqual(target);
    expect(f.calls.every(call => call.url.origin === origin)).toBe(true);
    expect(f.calls.every(call => call.options.redirect === 'manual')).toBe(
      true
    );
  });

  it.each([Date.parse('2026-11-29T10:04:46Z'), null, undefined])(
    'stops before the browser when staging database isolation is unverified: %s',
    async deployedAt => {
      const f = previewFetch({ identity: { deployedAt } });
      await expect(
        verifyCertificationPreview({
          target,
          testPrice,
          bypassSecret: 'fixture-bypass',
          fetchImpl: f.fetchImpl,
        })
      ).rejects.toThrow('staging database cutover');
      expect(
        f.calls.every(call => call.url.pathname === '/api/health/build-info')
      ).toBe(true);
    }
  );

  it.each([
    { identity: { commitSha: 'b'.repeat(40) } },
    { identity: { deploymentId: 'dpl_other' } },
    { identity: { environment: 'production' } },
    { chunk: 'pk_live_fixture' },
    { chunk: 'pk_test_fixture pk_live_fixture' },
    { chunk: 'no Stripe key' },
    { price: 'price_other' },
    { redirect: true },
  ])(
    'fails closed for mismatched identity or unsafe checkout surface: %j',
    async changed => {
      const f = previewFetch(changed);
      await expect(
        verifyCertificationPreview({
          target,
          testPrice,
          bypassSecret: 'fixture-bypass',
          fetchImpl: f.fetchImpl,
        })
      ).rejects.toThrow();
    }
  );
});
