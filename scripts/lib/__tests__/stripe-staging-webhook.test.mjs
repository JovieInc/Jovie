import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertTestKey,
  run,
  STAGING_WEBHOOK_EVENTS,
  STAGING_WEBHOOK_URL,
} from '../../../.github/scripts/stripe-staging-webhook.mjs';

const WORKFLOW = readFileSync(
  new URL(
    '../../../.github/workflows/stripe-staging-webhook.yml',
    import.meta.url
  ),
  'utf8'
);
const TYPES = readFileSync(
  new URL('../../../apps/web/lib/stripe/webhooks/types.ts', import.meta.url),
  'utf8'
);
const FAKE_SECRET = `whsec_${'f'.repeat(32)}`;

function fakeStripe(endpoints) {
  /** @type {Array<{method: string, path: string, search: string, body: string}>} */
  const calls = [];
  /** @type {any} */
  const fetchImpl = async (
    /** @type {string} */ url,
    /** @type {any} */ init
  ) => {
    const { pathname, search } = new URL(url);
    calls.push({
      method: init.method,
      path: pathname,
      search,
      body: init.body,
    });
    const json = body => ({ ok: true, status: 200, json: async () => body });
    if (init.method === 'GET')
      return json({ data: endpoints, has_more: false });
    if (init.method === 'POST' && pathname === '/v1/webhook_endpoints') {
      return json({
        id: 'we_new',
        url: STAGING_WEBHOOK_URL,
        status: 'enabled',
        livemode: false,
        enabled_events: STAGING_WEBHOOK_EVENTS,
        secret: FAKE_SECRET,
      });
    }
    return json({ id: pathname.split('/').at(-1), deleted: true });
  };
  return { calls, fetchImpl };
}

test('event list equals the webhook route SupportedEventType union', () => {
  const union = TYPES.match(/export type SupportedEventType =([^;]+);/)[1];
  const declared = [...union.matchAll(/'([a-z_.]+)'/g)].map(m => m[1]).sort();
  assert.deepEqual([...STAGING_WEBHOOK_EVENTS].sort(), declared);
});

test('refuses live or missing Stripe keys', async () => {
  assert.throws(() => assertTestKey('sk_live_abc'));
  assert.throws(() => assertTestKey(undefined));
  await assert.rejects(run(['inspect'], { STRIPE_SECRET_KEY: 'sk_live_x' }));
});

test('inspect reports staging endpoints by id only', async () => {
  const { fetchImpl } = fakeStripe([
    {
      id: 'we_a',
      url: STAGING_WEBHOOK_URL,
      status: 'enabled',
      livemode: false,
      enabled_events: ['*'],
      secret: FAKE_SECRET,
    },
    {
      id: 'we_b',
      url: 'https://jov.ie/api/stripe/webhooks',
      status: 'enabled',
      livemode: false,
      enabled_events: [],
    },
  ]);
  const result = await run(
    ['inspect'],
    { STRIPE_SECRET_KEY: 'sk_test_x' },
    fetchImpl
  );
  assert.deepEqual(
    result.stagingEndpoints.map(e => e.id),
    ['we_a']
  );
  assert.ok(!JSON.stringify(result).includes('whsec_'));
});

test('apply writes the secret only to a 0600 file and never to its output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stripe-webhook-'));
  const secretFile = join(dir, 'secret');
  const { calls, fetchImpl } = fakeStripe([]);
  const result = await run(
    ['apply'],
    { STRIPE_SECRET_KEY: 'sk_test_x', SECRET_FILE: secretFile },
    fetchImpl
  );
  assert.equal(result.createdEndpointId, 'we_new');
  assert.equal(readFileSync(secretFile, 'utf8'), FAKE_SECRET);
  assert.equal(statSync(secretFile).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(result).includes('whsec_'));
  const create = calls.find(c => c.method === 'POST');
  const params = new URLSearchParams(create.body);
  assert.equal(params.get('url'), STAGING_WEBHOOK_URL);
  assert.deepEqual(params.getAll('enabled_events[]'), [
    ...STAGING_WEBHOOK_EVENTS,
  ]);
});

test('disable-others disables only older enabled staging endpoints', async () => {
  const { calls, fetchImpl } = fakeStripe([
    {
      id: 'we_old',
      url: STAGING_WEBHOOK_URL,
      status: 'enabled',
      livemode: false,
    },
    {
      id: 'we_off',
      url: STAGING_WEBHOOK_URL,
      status: 'disabled',
      livemode: false,
    },
    {
      id: 'we_new',
      url: STAGING_WEBHOOK_URL,
      status: 'enabled',
      livemode: false,
    },
  ]);
  const result = await run(
    ['disable-others', 'we_new'],
    { STRIPE_SECRET_KEY: 'sk_test_x' },
    fetchImpl
  );
  assert.deepEqual(result.disabled, ['we_old']);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
});

test('workflow keeps the secret off argv and refuses non-test keys', () => {
  assert.match(WORKFLOW, /sk_test_\*\|rk_test_\*\)/);
  assert.match(
    WORKFLOW,
    /env add STRIPE_WEBHOOK_SECRET preview[\s\S]*< "\$secret_file"/
  );
  assert.match(WORKFLOW, /environment: Preview – jovie/);
  assert.doesNotMatch(WORKFLOW, /env add [A-Z_]+ production/);
  assert.doesNotMatch(WORKFLOW, /cat "\$secret_file"|echo "\$\(cat/);
});
