#!/usr/bin/env node
/**
 * node scripts/stripe-test-offer-price.mjs
 *
 * Makes sure Stripe's TEST account has the price the current Pro offer charges,
 * then checks that the app resolves to that exact price. A price change needs no
 * dashboard work: plan-prices.ts owns the amount, this creates the matching test
 * price once (found again by its lookup key), and a missing or wrong id in
 * apps/web/lib/stripe/price-id-mapping.ts fails here with the id to use.
 *
 * TEST mode only. It refuses a live key and any other account, never edits or
 * archives an existing price, and touches no customer or subscription.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolveCurrentProPriceId } from '../apps/web/lib/stripe/price-id-mapping.ts';

const API = 'https://api.stripe.com/v1';
const PRICE_ENV = 'STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY';

/** @param {string} source @param {RegExp} pattern @param {string} what */
function read(source, pattern, what) {
  const value = source.match(pattern)?.[1];
  if (!value) throw new Error(`could not read ${what}`);
  return value;
}

/** The offer as the app's own source states it. */
export function readOffer(
  plan = readFileSync(
    new URL('../apps/web/lib/config/plan-prices.ts', import.meta.url),
    'utf8'
  ),
  contract = readFileSync(
    new URL('../apps/web/lib/stripe/test-price-contract.ts', import.meta.url),
    'utf8'
  )
) {
  const pro = read(plan, /\n {2}pro: \{([\s\S]*?)\n {2}\},/u, 'the Pro offer');
  const usd = Number(read(pro, /monthlyUsd: (\d+(?:\.\d+)?),/u, 'monthlyUsd'));
  return {
    name: read(pro, /displayName: '([^']+)'/u, 'the plan name'),
    amount: Math.round(usd * 100),
    metadata: {
      offer: read(contract, /\boffer: '([^']+)'/u, 'the offer marker'),
      decision: read(contract, /\bdecision: '([^']+)'/u, 'the decision marker'),
    },
  };
}

export function offerMismatches(price, offer) {
  return Object.entries({
    livemode: price.livemode === false,
    active: price.active === true,
    currency: price.currency === 'usd',
    unit_amount: price.unit_amount === offer.amount,
    interval:
      price.recurring?.interval === 'month' &&
      price.recurring.interval_count === 1,
    usage_type: price.recurring?.usage_type === 'licensed',
    offer: price.metadata?.offer === offer.metadata.offer,
    decision: price.metadata?.decision === offer.metadata.decision,
  })
    .filter(([, ok]) => !ok)
    .map(([field]) => field);
}

/** Find the offer's test price by lookup key, or create it once. */
export async function ensureTestOfferPrice({
  key,
  accountId,
  offer = readOffer(),
  fetchImpl = fetch,
}) {
  if (!key?.startsWith('sk_test_'))
    throw new Error('STRIPE_SECRET_KEY must be an sk_test_ key');
  if (!accountId) throw new Error('STRIPE_TEST_ACCOUNT_ID is not configured');
  const call = async (path, body, idempotencyKey) => {
    const response = await fetchImpl(`${API}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${key}`,
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(body ? { body: new URLSearchParams(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const json = /** @type {any} */ (await response.json());
    if (!response.ok)
      throw new Error(
        `Stripe ${path.split('?')[0]}: HTTP ${response.status} ${json?.error?.code ?? ''}`.trim()
      );
    return json;
  };

  const account = await call('/account');
  if (account.id !== accountId)
    throw new Error('the test key belongs to another Stripe account');

  const lookupKey = `${offer.metadata.offer}_month_usd_${offer.amount}`;
  const found = await call(
    `/prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(lookupKey)}`
  );
  let price = found.data[0];
  const created = !price;
  price ??= await call(
    '/prices',
    {
      currency: 'usd',
      unit_amount: String(offer.amount),
      'recurring[interval]': 'month',
      'product_data[name]': offer.name,
      nickname: offer.name,
      lookup_key: lookupKey,
      'metadata[offer]': offer.metadata.offer,
      'metadata[decision]': offer.metadata.decision,
    },
    `jovie-${lookupKey}`
  );
  const wrong = offerMismatches(price, offer);
  if (wrong.length)
    throw new Error(
      `test price ${price.id} does not match the offer: ${wrong.join(', ')}`
    );
  return { id: price.id, created };
}

export async function main(env = process.env, fetchImpl = fetch) {
  const { id, created } = await ensureTestOfferPrice({
    key: env.STRIPE_SECRET_KEY,
    accountId: env.STRIPE_TEST_ACCOUNT_ID,
    fetchImpl,
  });
  console.log(`Test offer price ${id} ${created ? 'created' : 'found'}.`);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `Test offer price: \`${id}\`\n`);
  const resolved = resolveCurrentProPriceId(env[PRICE_ENV]);
  if (resolved === id) return 0;
  console.error(
    `::error::The app resolves the configured price to ${resolved ?? 'nothing'}, but the offer's test price is ${id}. Point the retired id at it in SUPERSEDED_PRO_PRICE_IDS (apps/web/lib/stripe/price-id-mapping.ts).`
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      console.error(
        `::error::${error instanceof Error ? error.message : error}`
      );
      process.exitCode = 1;
    }
  );
