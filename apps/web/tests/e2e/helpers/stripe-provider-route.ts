const PROVIDER_ORIGIN = 'https://staging.jov.ie';
const WEBHOOK_PATH = '/api/stripe/webhooks';
const BUILD_INFO_URL = `${PROVIDER_ORIGIN}/api/health/build-info`;
const CHECKOUT_EVENT = 'checkout.session.completed';
const MAX_PAGES = 3;
const PAGE_SIZE = 100;
const REQUEST_TIMEOUT_MS = 5_000;
const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const ENDPOINT = /^we_[A-Za-z0-9]+$/;

/** The existing validated TEST client satisfies this read-only capability. */
export interface StripeEndpointReader {
  webhookEndpoints: {
    list(
      params: { limit: number; starting_after?: string },
      options: { timeout: number; maxNetworkRetries: number }
    ): Promise<unknown>;
  };
}

interface EndpointObservation {
  id: string;
  status: 'enabled' | 'disabled';
  mode: 'test' | 'live';
  origin: string | null;
  path: string | null;
  eventMode: 'checkout.session.completed' | 'all' | 'absent';
}

type BlockReason =
  | 'invalid-expected-runtime'
  | 'inventory-unavailable'
  | 'invalid-inventory'
  | 'incomplete-inventory'
  | 'no-enabled-test-checkout-route'
  | 'alias-unavailable'
  | 'invalid-alias-response'
  | 'alias-build-mismatch';

export interface StripeProviderRouteReceipt {
  schema: 'jovie.stripe-provider-route/v1';
  scope: 'endpoint-configuration-and-anonymous-runtime';
  outcome: 'configured-route-observed' | 'blocked';
  reason: BlockReason | null;
  observedAt: string;
  expected: { commitSha: string | null; deploymentId: string | null };
  endpoints: EndpointObservation[];
  runtime: {
    commitSha: string;
    deploymentId: string;
    environment: 'preview' | 'production' | 'local';
  } | null;
}

interface RouteOptions {
  stripeClient: StripeEndpointReader;
  appSha: string | undefined;
  deploymentId: string | undefined;
  record?: (receipt: StripeProviderRouteReceipt) => void | Promise<void>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Never retain a query, credentials, an arbitrary path, or provider metadata. */
function endpointObservation(value: unknown): EndpointObservation | null {
  const row = object(value);
  if (
    typeof row.id !== 'string' ||
    !ENDPOINT.test(row.id) ||
    (row.status !== 'enabled' && row.status !== 'disabled') ||
    typeof row.livemode !== 'boolean' ||
    typeof row.url !== 'string' ||
    !Array.isArray(row.enabled_events) ||
    !row.enabled_events.every(event => typeof event === 'string')
  ) {
    return null;
  }
  let origin: string | null = null;
  let path: string | null = null;
  try {
    const url = new URL(row.url);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.port
    ) {
      origin = url.origin;
      path = url.pathname === WEBHOOK_PATH ? WEBHOOK_PATH : '[other path]';
    }
  } catch {
    // A malformed endpoint can never qualify, and its raw URL stays private.
  }
  return {
    id: row.id,
    status: row.status,
    mode: row.livemode ? 'live' : 'test',
    origin,
    path,
    eventMode: row.enabled_events.includes(CHECKOUT_EVENT)
      ? CHECKOUT_EVENT
      : row.enabled_events.includes('*')
        ? 'all'
        : 'absent',
  };
}

async function inspectRoute(options: RouteOptions) {
  const receipt: StripeProviderRouteReceipt = {
    schema: 'jovie.stripe-provider-route/v1',
    scope: 'endpoint-configuration-and-anonymous-runtime',
    outcome: 'blocked',
    reason: null,
    observedAt: new Date((options.now ?? Date.now)()).toISOString(),
    expected: {
      commitSha:
        typeof options.appSha === 'string' && SHA.test(options.appSha)
          ? options.appSha
          : null,
      deploymentId:
        typeof options.deploymentId === 'string' &&
        DEPLOYMENT.test(options.deploymentId)
          ? options.deploymentId
          : null,
    },
    endpoints: [],
    runtime: null,
  };
  const blocked = (reason: BlockReason) => ({ ...receipt, reason });
  if (!receipt.expected.commitSha || !receipt.expected.deploymentId)
    return blocked('invalid-expected-runtime');

  const seenIds = new Set<string>();
  let cursor: string | undefined;
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    let response: Record<string, unknown>;
    try {
      response = object(
        await options.stripeClient.webhookEndpoints.list(
          { limit: PAGE_SIZE, ...(cursor ? { starting_after: cursor } : {}) },
          { timeout: REQUEST_TIMEOUT_MS, maxNetworkRetries: 0 }
        )
      );
    } catch {
      return blocked('inventory-unavailable');
    }
    if (
      !Array.isArray(response.data) ||
      response.data.length > PAGE_SIZE ||
      typeof response.has_more !== 'boolean'
    ) {
      return blocked('invalid-inventory');
    }
    for (const row of response.data) {
      const endpoint = endpointObservation(row);
      if (!endpoint || seenIds.has(endpoint.id))
        return blocked('invalid-inventory');
      seenIds.add(endpoint.id);
      receipt.endpoints.push(endpoint);
      cursor = endpoint.id;
    }
    if (!response.has_more) {
      complete = true;
      break;
    }
    if (response.data.length === 0) return blocked('incomplete-inventory');
  }
  if (!complete) return blocked('incomplete-inventory');
  if (
    !receipt.endpoints.some(
      endpoint =>
        endpoint.origin === PROVIDER_ORIGIN &&
        endpoint.path === WEBHOOK_PATH &&
        endpoint.status === 'enabled' &&
        endpoint.mode === 'test' &&
        endpoint.eventMode !== 'absent'
    )
  ) {
    return blocked('no-enabled-test-checkout-route');
  }

  let payload: unknown;
  try {
    const response = await (options.fetchImpl ?? fetch)(BUILD_INFO_URL, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (
      response.status !== 200 ||
      response.redirected ||
      response.url !== BUILD_INFO_URL
    ) {
      return blocked('alias-unavailable');
    }
    const body = await response.text();
    if (body.length > 8_192) return blocked('invalid-alias-response');
    payload = JSON.parse(body);
  } catch {
    return blocked('alias-unavailable');
  }
  const runtime = object(payload);
  if (
    typeof runtime.commitSha !== 'string' ||
    !SHA.test(runtime.commitSha) ||
    typeof runtime.deploymentId !== 'string' ||
    !DEPLOYMENT.test(runtime.deploymentId) ||
    (runtime.environment !== 'preview' &&
      runtime.environment !== 'production' &&
      runtime.environment !== 'local')
  ) {
    return blocked('invalid-alias-response');
  }
  receipt.runtime = {
    commitSha: runtime.commitSha,
    deploymentId: runtime.deploymentId,
    environment: runtime.environment,
  };
  if (
    receipt.runtime.commitSha !== receipt.expected.commitSha ||
    receipt.runtime.deploymentId !== receipt.expected.deploymentId ||
    receipt.runtime.environment !== 'preview'
  ) {
    return blocked('alias-build-mismatch');
  }
  return { ...receipt, outcome: 'configured-route-observed' as const };
}

/**
 * Inspect existing TEST endpoint configuration immediately before purchase.
 * This cannot freeze the alias or prove signature custody/delivery. The original
 * provider event and exact handler-runtime grant must still be observed afterward.
 */
export async function assertStripeProviderRoute(options: RouteOptions) {
  const receipt = await inspectRoute(options);
  const passed = receipt.outcome === 'configured-route-observed';
  const reason = receipt.reason;
  await options.record?.(receipt);
  if (!passed) {
    throw new Error(`Stripe TEST provider route blocked: ${reason}`);
  }
  return receipt;
}
