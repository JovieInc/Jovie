// A few scripts and canon files cannot import the web app's price module (sparse
// checkouts, JSON). Each copy is compared with the owner here, so a price or name
// change that misses one fails before it ships.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ensureTestOfferPrice,
  offerMismatches,
  readOffer,
} from '../../stripe-test-offer-price.mjs';
import { PRO_OFFER } from '../prod-cert-probes.mjs';

const root = resolve(import.meta.dirname, '../../..');
const text = path => readFileSync(resolve(root, path), 'utf8');
const offer = readOffer();
const usd = offer.amount / 100;

describe('copies of the paid offer match plan-prices.ts', () => {
  it('production certification probes', () => {
    expect(PRO_OFFER).toMatchObject({
      monthlyUsd: usd,
      amountCents: offer.amount,
    });
  });

  it('live page markers and judge personas', () => {
    expect(text('scripts/invariants/done-sprint-invariants.mjs')).toContain(
      `'$${usd}',`
    );
    const rubric = text('scripts/funnel-judge/rubric.mjs');
    const amounts = rubric.match(/\$\d+(?=\/mo)/g);
    expect(amounts?.length).toBeGreaterThan(0);
    expect(new Set(amounts)).toEqual(new Set([`$${usd}`]));
  });

  it.each(['jovie-web', 'jovie-ios'])('%s certification', id => {
    const product = JSON.parse(text(`canon/certification/${id}.json`));
    expect(product.paidOutcome).toMatchObject({ plan: offer.name, price: usd });
    const paid = findSteps(product).find(
      step => step?.kind === 'paid-conversion' && step.oraclePattern
    );
    const pattern = new RegExp(paid.oraclePattern, 'su');
    expect(pattern.test(`${offer.name} $${usd}/mo`)).toBe(true);
    expect(pattern.test(`${offer.name} $${usd + 1}/mo`)).toBe(false);
  });
});

function findSteps(node) {
  if (!node || typeof node !== 'object') return [];
  const own = 'oraclePattern' in node ? [node] : [];
  return own.concat(Object.values(node).flatMap(findSteps));
}

describe('the Stripe test price for the offer', () => {
  const price = {
    id: 'price_test20',
    livemode: false,
    active: true,
    currency: 'usd',
    unit_amount: offer.amount,
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
    metadata: offer.metadata,
  };
  const stripe =
    (found, calls = []) =>
    async (url, init) => {
      const path = String(url).replace('https://api.stripe.com/v1', '');
      calls.push(`${init.method} ${path.split('?')[0]}`);
      if (path === '/account') return Response.json({ id: 'acct_test' });
      return Response.json(init.method === 'POST' ? price : { data: found });
    };
  const run = (fetchImpl, over = {}) =>
    ensureTestOfferPrice({
      key: 'sk_test_x',
      accountId: 'acct_test',
      fetchImpl,
      ...over,
    });

  it('creates it once and then finds it', async () => {
    const calls = [];
    await expect(run(stripe([], calls))).resolves.toEqual({
      id: 'price_test20',
      created: true,
    });
    expect(calls).toEqual(['GET /account', 'GET /prices', 'POST /prices']);
    await expect(run(stripe([price]))).resolves.toEqual({
      id: 'price_test20',
      created: false,
    });
  });

  it('refuses a live key, another account and a price off the offer', async () => {
    await expect(run(stripe([]), { key: 'sk_live_x' })).rejects.toThrow(
      /sk_test_/
    );
    await expect(run(stripe([]), { accountId: 'acct_x' })).rejects.toThrow(
      /another Stripe account/
    );
    const wrong = { ...price, unit_amount: offer.amount - 1 };
    expect(offerMismatches(wrong, offer)).toEqual(['unit_amount']);
    await expect(run(stripe([wrong]))).rejects.toThrow(/unit_amount/);
  });
});
