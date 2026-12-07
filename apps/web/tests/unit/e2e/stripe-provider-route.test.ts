// @vitest-environment node
import type Stripe from 'stripe';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  assertStripeProviderRoute,
  type StripeEndpointReader,
  type StripeProviderRouteReceipt,
} from '../../e2e/helpers/stripe-provider-route';

const appSha = 'a'.repeat(40);
const deploymentId = 'dpl_exact123';
const buildInfoUrl = 'https://staging.jov.ie/api/health/build-info';
const webhookUrl = 'https://staging.jov.ie/api/stripe/webhooks';

function credentialEndpointUrl() {
  const url = new URL(webhookUrl);
  url.username = 'fixture-user';
  url.password = 'password-secret';
  return url.href;
}

function endpoint(overrides: Record<string, unknown> = {}) {
  return {
    id: 'we_fixture',
    status: 'enabled',
    livemode: false,
    enabled_events: ['checkout.session.completed'],
    url: webhookUrl,
    ...overrides,
  };
}

function response(
  payload: unknown = {
    commitSha: appSha,
    deploymentId,
    environment: 'preview',
  },
  status = 200,
  url = buildInfoUrl
) {
  const result = new Response(JSON.stringify(payload), { status });
  Object.defineProperty(result, 'url', { value: url });
  return result;
}

function setup(rows: unknown[] = [endpoint()]) {
  const list = vi
    .fn<StripeEndpointReader['webhookEndpoints']['list']>()
    .mockResolvedValue({ data: rows, has_more: false });
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response());
  const record = vi.fn<(receipt: StripeProviderRouteReceipt) => void>();
  const options = {
    stripeClient: { webhookEndpoints: { list } },
    appSha,
    deploymentId,
    fetchImpl,
    record,
    now: () => 0,
  };
  return { options, list, fetchImpl, record };
}

describe('read-only Stripe provider route preflight', () => {
  it('observes endpoint configuration and the anonymous exact Preview without claiming delivery', async () => {
    expectTypeOf<Stripe>().toExtend<StripeEndpointReader>();
    const { options, list, fetchImpl, record } = setup();
    const receipt = await assertStripeProviderRoute(options);
    expect(receipt).toMatchObject({
      schema: 'jovie.stripe-provider-route/v1',
      scope: 'endpoint-configuration-and-anonymous-runtime',
      outcome: 'configured-route-observed',
      reason: null,
      expected: { commitSha: appSha, deploymentId },
      runtime: { commitSha: appSha, deploymentId, environment: 'preview' },
      endpoints: [
        {
          id: 'we_fixture',
          origin: 'https://staging.jov.ie',
          path: '/api/stripe/webhooks',
          status: 'enabled',
          mode: 'test',
          eventMode: 'checkout.session.completed',
        },
      ],
    });
    expect(list).toHaveBeenCalledWith(
      { limit: 100 },
      { timeout: 5_000, maxNetworkRetries: 0 }
    );
    expect(fetchImpl).toHaveBeenCalledWith(buildInfoUrl, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: expect.any(AbortSignal),
    });
    expect(record).toHaveBeenCalledWith(receipt);
    expect(JSON.stringify(receipt)).not.toMatch(/delivered|certified/);
  });

  it('drops URL queries, arbitrary paths, descriptions, metadata and signing secrets from retained observations', async () => {
    const { options, record } = setup([
      endpoint({
        id: 'we_other',
        url: 'https://staging.jov.ie/private-path-secret?token=query-secret',
        description: 'description-secret',
        metadata: { token: 'metadata-secret' },
        secret: 'whsec_signingsecret',
      }),
      endpoint({
        url: `${webhookUrl}?x-vercel-protection-bypass=query-secret`,
      }),
    ]);
    const receipt = await assertStripeProviderRoute(options);
    expect(receipt.endpoints[0]?.path).toBe('[other path]');
    expect(receipt.endpoints[1]?.path).toBe('/api/stripe/webhooks');
    const serialized = JSON.stringify(record.mock.calls);
    expect(serialized).not.toMatch(
      /query-secret|private-path-secret|description-secret|metadata-secret|whsec_|x-vercel|\?/
    );
  });

  it('reads the complete paginated inventory and accepts an all-events TEST endpoint', async () => {
    const { options, list } = setup();
    list
      .mockResolvedValueOnce({
        data: [endpoint({ id: 'we_disabled', status: 'disabled' })],
        has_more: true,
      })
      .mockResolvedValueOnce({
        data: [endpoint({ id: 'we_selected', enabled_events: ['*'] })],
        has_more: false,
      });
    const receipt = await assertStripeProviderRoute(options);
    expect(list).toHaveBeenNthCalledWith(
      2,
      { limit: 100, starting_after: 'we_disabled' },
      { timeout: 5_000, maxNetworkRetries: 0 }
    );
    expect(receipt.endpoints[1]?.eventMode).toBe('all');
  });

  it.each([
    ['malformed URL', { url: 'https://[private-query-secret' }],
    ['credentials', { url: credentialEndpointUrl() }],
    ['fragment', { url: `${webhookUrl}#fragment-secret` }],
    ['wrong path', { url: 'https://staging.jov.ie/private-path-secret' }],
    ['wrong origin', { url: 'https://elsewhere.example/api/stripe/webhooks' }],
    ['plain HTTP', { url: 'http://staging.jov.ie/api/stripe/webhooks' }],
    [
      'nonstandard port',
      { url: 'https://staging.jov.ie:8443/api/stripe/webhooks' },
    ],
    ['live mode', { livemode: true }],
    ['disabled', { status: 'disabled' }],
    ['missing event', { enabled_events: ['customer.created'] }],
  ] as const)(
    'blocks %s before probing or purchasing',
    async (_label, overrides) => {
      const { options, fetchImpl, record } = setup([endpoint(overrides)]);
      await expect(assertStripeProviderRoute(options)).rejects.toThrow(
        'no-enabled-test-checkout-route'
      );
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(JSON.stringify(record.mock.calls)).not.toMatch(
        /password-secret|private-query-secret|fragment-secret|private-path-secret/
      );
    }
  );

  it('bounds partial listings to three pages even when a candidate was found', async () => {
    const { options, list, fetchImpl, record } = setup();
    for (const id of ['we_first', 'we_second', 'we_third']) {
      list.mockResolvedValueOnce({
        data: [endpoint({ id })],
        has_more: true,
      });
    }
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'incomplete-inventory'
    );
    expect(list).toHaveBeenCalledTimes(3);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'blocked',
        reason: 'incomplete-inventory',
      })
    );
  });

  it('rejects an empty partial listing and repeated pagination identities', async () => {
    const empty = setup();
    empty.list.mockResolvedValue({ data: [], has_more: true });
    await expect(assertStripeProviderRoute(empty.options)).rejects.toThrow(
      'incomplete-inventory'
    );
    expect(empty.list).toHaveBeenCalledTimes(1);

    const repeated = setup();
    repeated.list.mockResolvedValue({ data: [endpoint()], has_more: true });
    await expect(assertStripeProviderRoute(repeated.options)).rejects.toThrow(
      'invalid-inventory'
    );
    expect(repeated.fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    null,
    { data: null, has_more: false },
    { data: [endpoint()], has_more: 'false' },
    { data: [endpoint({ id: 'private-id-secret' })], has_more: false },
    { data: [endpoint({ enabled_events: null })], has_more: false },
    { data: Array.from({ length: 101 }, () => endpoint()), has_more: false },
  ])(
    'refuses malformed API shapes without exposing the response',
    async page => {
      const { options, list, record } = setup();
      list.mockResolvedValue(page);
      await expect(assertStripeProviderRoute(options)).rejects.toThrow(
        'invalid-inventory'
      );
      expect(JSON.stringify(record.mock.calls)).not.toContain(
        'private-id-secret'
      );
    }
  );

  it('replaces raw API failures with a bounded reason', async () => {
    const { options, list, record, fetchImpl } = setup();
    list.mockRejectedValue(
      new Error('sk_test_private-key ?token=private-query')
    );
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      /^Stripe TEST provider route blocked: inventory-unavailable$/
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(JSON.stringify(record.mock.calls)).not.toMatch(
      /private-key|private-query/
    );
  });

  it.each([401, 302, 503])(
    'refuses an anonymous alias status of %s',
    async status => {
      const { options, fetchImpl } = setup();
      fetchImpl.mockResolvedValue(
        response({ private: 'not-retained' }, status)
      );
      await expect(assertStripeProviderRoute(options)).rejects.toThrow(
        'alias-unavailable'
      );
    }
  );

  it('bounds alias failures and body size without retaining private response text', async () => {
    const { options, fetchImpl, record } = setup();
    fetchImpl.mockRejectedValueOnce(
      new Error('private-fetch-error?token=secret')
    );
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'alias-unavailable'
    );
    fetchImpl.mockResolvedValueOnce(response('private-body'.repeat(1_000)));
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'invalid-alias-response'
    );
    const html = new Response('<html>private-body</html>');
    Object.defineProperty(html, 'url', { value: buildInfoUrl });
    fetchImpl.mockResolvedValueOnce(html);
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'alias-unavailable'
    );
    expect(JSON.stringify(record.mock.calls)).not.toMatch(
      /private-fetch-error|private-body|secret/
    );
  });

  it('refuses a followed or foreign-origin response instead of treating sign-in as runtime identity', async () => {
    const { options, fetchImpl } = setup();
    fetchImpl.mockResolvedValue(
      response(undefined, 200, 'https://elsewhere.example/')
    );
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'alias-unavailable'
    );
    const redirected = response();
    Object.defineProperty(redirected, 'redirected', { value: true });
    fetchImpl.mockResolvedValue(redirected);
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'alias-unavailable'
    );
  });

  it.each([
    { commitSha: 'b'.repeat(40), deploymentId, environment: 'preview' },
    { commitSha: appSha, deploymentId: 'dpl_other', environment: 'preview' },
    { commitSha: appSha, deploymentId, environment: 'production' },
  ])(
    'blocks an alias that no longer serves the exact isolated Preview',
    async runtime => {
      const { options, fetchImpl, record } = setup();
      fetchImpl.mockResolvedValue(response(runtime));
      await expect(assertStripeProviderRoute(options)).rejects.toThrow(
        'alias-build-mismatch'
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'blocked', runtime })
      );
    }
  );

  it.each([
    { commitSha: 'private-value', deploymentId, environment: 'preview' },
    {
      commitSha: appSha,
      deploymentId: 'private-value',
      environment: 'preview',
    },
    {
      commitSha: appSha,
      deploymentId,
      environment: { private: 'private-value' },
    },
  ])(
    'does not retain private response fields or malformed runtime values',
    async runtime => {
      const { options, fetchImpl, record } = setup();
      fetchImpl.mockResolvedValue(
        response({
          ...runtime,
          secret: 'private-response-secret',
        })
      );
      await expect(assertStripeProviderRoute(options)).rejects.toThrow(
        'invalid-alias-response'
      );
      expect(JSON.stringify(record.mock.calls)).not.toMatch(
        /private-value|private-response-secret/
      );
    }
  );

  it('never begins remote reads for an invalid expected deployment', async () => {
    const { options, list, fetchImpl, record } = setup();
    await expect(
      assertStripeProviderRoute({
        ...options,
        appSha: 'private-invalid-expectation',
        deploymentId: undefined,
      })
    ).rejects.toThrow('invalid-expected-runtime');
    expect(list).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(JSON.stringify(record.mock.calls)).not.toContain(
      'private-invalid-expectation'
    );
  });

  it('cannot turn a blocked readback into a pass through the receipt writer', async () => {
    const { options } = setup([endpoint({ status: 'disabled' })]);
    options.record.mockImplementation(receipt => {
      receipt.outcome = 'configured-route-observed';
      receipt.reason = null;
    });
    await expect(assertStripeProviderRoute(options)).rejects.toThrow(
      'no-enabled-test-checkout-route'
    );
  });
});
