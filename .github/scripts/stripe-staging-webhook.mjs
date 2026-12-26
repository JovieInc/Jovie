#!/usr/bin/env node
// Stripe TEST-mode staging webhook provisioning for
// .github/workflows/stripe-staging-webhook.yml.
//
// Usage:
//   node stripe-staging-webhook.mjs inspect
//   SECRET_FILE=/path node stripe-staging-webhook.mjs apply
//   node stripe-staging-webhook.mjs disable-others <we_id>
//   node stripe-staging-webhook.mjs rollback <we_id>
//
// Never prints a signing secret. On apply, the new endpoint's secret is written
// only to SECRET_FILE (mode 0600); stdout carries names-only JSON.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const STAGING_WEBHOOK_URL = 'https://staging.jov.ie/api/stripe/webhooks';

// Must equal SupportedEventType in apps/web/lib/stripe/webhooks/types.ts
// (asserted by scripts/lib/__tests__/stripe-staging-webhook.test.mjs).
export const STAGING_WEBHOOK_EVENTS = Object.freeze([
  'checkout.session.completed',
  'checkout.session.expired',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
  'refund.failed',
]);

const API = 'https://api.stripe.com/v1';
const MAX_PAGES = 5;

export function assertTestKey(key) {
  if (typeof key !== 'string' || !/^(sk|rk)_test_/.test(key)) {
    throw new Error('refusing: STRIPE_SECRET_KEY is not a test-mode key');
  }
}

/** Names-only view of an endpoint; drops every field that could carry a secret. */
export function observe(endpoint) {
  return {
    id: String(endpoint.id),
    status: endpoint.status === 'enabled' ? 'enabled' : 'disabled',
    livemode: endpoint.livemode === true,
    eventCount: Array.isArray(endpoint.enabled_events)
      ? endpoint.enabled_events.length
      : 0,
  };
}

export function stagingEndpoints(endpoints) {
  return endpoints.filter(
    endpoint =>
      endpoint?.url === STAGING_WEBHOOK_URL && endpoint.livemode !== true
  );
}

function client(key, fetchImpl) {
  const auth = `Basic ${Buffer.from(`${key}:`).toString('base64')}`;
  return async function stripe(method, path, form) {
    const response = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        authorization: auth,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: form ? form.toString() : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Stripe error bodies never contain signing secrets; keep only the type.
      throw new Error(
        `Stripe ${method} ${path.split('?')[0]} failed: ${response.status} ${body?.error?.type ?? ''}`
      );
    }
    return body;
  };
}

async function listAll(stripe) {
  const rows = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('starting_after', cursor);
    const body = await stripe('GET', `/webhook_endpoints?${query}`);
    if (body.livemode === true) throw new Error('refusing: live-mode response');
    const data = Array.isArray(body.data) ? body.data : [];
    rows.push(...data);
    if (!body.has_more || data.length === 0) return rows;
    cursor = data.at(-1).id;
  }
  throw new Error('webhook endpoint inventory incomplete');
}

export async function run(argv, env = process.env, fetchImpl = fetch) {
  const [mode = 'inspect', target] = argv;
  assertTestKey(env.STRIPE_SECRET_KEY);
  const stripe = client(env.STRIPE_SECRET_KEY, fetchImpl);

  if (mode === 'rollback' || mode === 'disable-others') {
    if (!/^we_[A-Za-z0-9]+$/.test(target ?? ''))
      throw new Error('endpoint id required');
  }

  if (mode === 'rollback') {
    await stripe('DELETE', `/webhook_endpoints/${target}`);
    return { rolledBack: target };
  }

  const existing = stagingEndpoints(await listAll(stripe));

  if (mode === 'disable-others') {
    const disabled = [];
    for (const endpoint of existing) {
      if (endpoint.id === target || endpoint.status !== 'enabled') continue;
      await stripe(
        'POST',
        `/webhook_endpoints/${endpoint.id}`,
        new URLSearchParams({ disabled: 'true' })
      );
      disabled.push(endpoint.id);
    }
    return { kept: target, disabled };
  }

  if (mode === 'inspect') {
    return {
      mode,
      stagingEndpoints: existing.map(observe),
      createdEndpointId: null,
    };
  }

  if (mode !== 'apply') throw new Error(`unknown mode: ${mode}`);
  if (!env.SECRET_FILE) throw new Error('SECRET_FILE required for apply');

  const form = new URLSearchParams({
    url: STAGING_WEBHOOK_URL,
    description:
      'staging.jov.ie test-mode webhook (stripe-staging-webhook.yml)',
    'metadata[managed_by]': 'stripe-staging-webhook.yml',
  });
  for (const event of STAGING_WEBHOOK_EVENTS)
    form.append('enabled_events[]', event);
  const created = await stripe('POST', '/webhook_endpoints', form);
  if (created.livemode === true) {
    await stripe('DELETE', `/webhook_endpoints/${created.id}`);
    throw new Error('refusing: created endpoint is live mode');
  }
  const secret = created.secret;
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) {
    await stripe('DELETE', `/webhook_endpoints/${created.id}`);
    throw new Error('created endpoint returned no signing secret');
  }
  writeFileSync(env.SECRET_FILE, secret, { mode: 0o600 });
  return {
    mode,
    stagingEndpoints: [...existing, created].map(observe),
    createdEndpointId: created.id,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run(process.argv.slice(2))
    .then(result => process.stdout.write(`${JSON.stringify(result)}\n`))
    .catch(error => {
      process.stderr.write(`::error::${error.message}\n`);
      process.exit(1);
    });
}
