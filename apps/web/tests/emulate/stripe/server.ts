import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { text } from 'node:stream/consumers';
import Stripe from 'stripe';
import type { EmulatorOptions } from '../kit';
import { type Dispatch, id, now, priceId, seed } from './billing';
import { ResourceError } from './resources';
import { Billing } from './state';

function json(value: unknown, status = 200) {
  return Response.json(value, { status });
}
async function handle(
  req: IncomingMessage,
  origin: string,
  upstream: string,
  state: Billing,
  key: string
) {
  const url = new URL(origin + req.url);
  const path = url.pathname;
  const method = req.method ?? 'GET';
  const body = method === 'GET' ? undefined : await text(req);
  const params = body ? new URLSearchParams(body) : url.searchParams;
  if (path.startsWith('/v1/')) {
    if (req.headers.authorization !== 'Bearer ' + key)
      throw new ResourceError('Invalid emulator key', 401);
    if (path === '/v1/account')
      return json({
        id: 'acct_emulate_test',
        object: 'account',
        charges_enabled: true,
        payouts_enabled: true,
      } satisfies Partial<Stripe.Account>);
    const result = await state.route(method, path, params, origin);
    if (result !== undefined) return json(result);
  }
  if (path.startsWith('/portal/') || path.startsWith('/connect/'))
    return new Response('Local Stripe test session');
  const response = await fetch(upstream + path + url.search, {
    method,
    body,
    headers: {
      authorization: 'Bearer ' + key,
      'content-type': 'application/x-www-form-urlencoded',
    },
    redirect: 'manual',
  });
  const complete = /^\/checkout\/([^/]+)\/complete$/.exec(path);
  if (method === 'POST' && complete && response.status < 400)
    await state.complete(complete[1]);
  if (!response.ok || method !== 'POST') return response;
  if (path === '/v1/checkout/sessions') {
    const session: Stripe.Checkout.Session = await response.json();
    session.url = origin + '/checkout/' + session.id;
    state.sessions.set(session.id, session);
    if (session.mode === 'subscription') state.draft.set(session.id, params);
    return json(session);
  }
  if (path === '/v1/prices' && params.has('recurring[interval]')) {
    const result: Stripe.Price = await response.json();
    const recurring = {
      interval: params.get('recurring[interval]'),
      interval_count: 1,
      usage_type: 'licensed',
    };
    Object.assign(result, {
      recurring,
      unit_amount: Number(result.unit_amount),
      billing_scheme: 'per_unit',
      transform_quantity: null,
    });
    state.prices.set(result.id, result);
    return json(result);
  }
  return response;
}

export async function startStripe(
  app: string,
  options: EmulatorOptions['stripe']
) {
  const { createEmulator, closeHttpServer } = await import('emulate');
  const key = 'sk_test_emulate_' + randomUUID();
  const secret = 'whsec_emulate_' + randomUUID();
  const upstream = await createEmulator({
    service: 'stripe',
    hostname: '127.0.0.1',
    port: 0,
    seed: { stripe: seed },
  });
  const api = new Stripe(key, {
    host: '127.0.0.1',
    port: Number(new URL(upstream.url).port),
    protocol: 'http',
  });
  const dispatch: Dispatch = async (type, object) => {
    const payload = JSON.stringify({
      id: id('evt'),
      object: 'event',
      created: now(),
      livemode: false,
      type,
      data: { object },
    });
    const signature = api.webhooks.generateTestHeaderString({
      payload,
      secret,
    });
    for (let i = 0; i < (options?.duplicate ? 2 : 1); i++) {
      const res = await fetch(app + '/api/stripe/webhooks', {
        method: 'POST',
        body: payload,
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signature,
        },
        redirect: 'error',
      });
      await res.body?.cancel();
      if (!res.ok)
        throw new ResourceError(
          'Webhook ' + type + ' returned ' + res.status,
          502
        );
    }
  };
  const fresh = () => new Billing(dispatch, api, !!options?.outOfOrder);
  let state = fresh();
  let url = '';
  const cache = new Map<string, Promise<Response>>();
  const server = createServer(async (req, res) => {
    try {
      const token = req.method === 'POST' && req.headers['idempotency-key'];
      const cacheKey =
        token && req.headers.authorization === 'Bearer ' + key
          ? req.url + ':' + token
          : '';
      const task =
        cache.get(cacheKey) ?? handle(req, url, upstream.url, state, key);
      if (cacheKey) cache.set(cacheKey, task);
      const response = (await task).clone();
      res.statusCode = response.status;
      for (const header of ['content-type', 'location']) {
        const value = response.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.statusCode = error instanceof ResourceError ? error.status : 500;
      res.end(
        JSON.stringify({
          error: {
            type: 'invalid_request_error',
            message: error instanceof Error ? error.message : 'Emulator failed',
          },
        })
      );
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing Stripe address');
    url = 'http://127.0.0.1:' + address.port;
    return {
      url,
      env: {
        STRIPE_TEST_ACCOUNT_ID: 'acct_emulate_test',
        STRIPE_SECRET_KEY: key,
        STRIPE_WEBHOOK_SECRET: secret,
        STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: priceId,
        STRIPE_PRICE_PRO_MONTHLY: priceId,
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_emulate_' + randomUUID(),
      },
      reset() {
        state = fresh();
        cache.clear();
        upstream.reset();
      },
      async close() {
        await Promise.all([closeHttpServer(server), upstream.close()]);
      },
    };
  } catch (error) {
    await upstream.close();
    throw error;
  }
}
