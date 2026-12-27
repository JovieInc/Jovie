import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFER } from '@/lib/billing/offer';
import { CURRENT_PRICE_VERSION_ID } from '@/lib/billing/price-versions';
import {
  canonicalProPriceId,
  LIVE_CHECKOUT_CHECK_ID,
  type LiveCheckoutSession,
  type LiveCheckoutStripe,
  liveSessionProblems,
  liveStripe,
  main,
  payableProPrice,
} from './live-checkout-probe';

const ORIGIN = 'https://jovie-abc123-jovie.vercel.app';
const PRICE = 'price_live_pro';
const SESSION = 'cs_live_a1b2c3d4e5f6';
const PRO = OFFER.plans.pro;
const LIST = { priceId: PRICE, amountCents: PRO.amountCents };
const EARLIER = { priceId: 'price_live_earlier', amountCents: 1200 };

function pricingBody(overrides: Record<string, unknown> = {}) {
  return {
    pricingOptions: [
      {
        description: PRO.displayName,
        interval: PRO.interval,
        priceId: PRICE,
        amount: PRO.amountCents,
        currency: OFFER.currency,
        ...overrides,
      },
    ],
  };
}

function lockBody(
  price: { priceId: string; amountCents: number } = LIST,
  priceVersionId: string = CURRENT_PRICE_VERSION_ID
) {
  return {
    priceLock: {
      priceVersionId,
      month: { ...price, currency: OFFER.currency, interval: PRO.interval },
    },
  };
}

function openSession(
  overrides: Partial<LiveCheckoutSession> = {}
): LiveCheckoutSession {
  return {
    id: SESSION,
    livemode: true,
    mode: 'subscription',
    status: 'open',
    payment_status: 'unpaid',
    amount_subtotal: PRO.amountCents,
    currency: OFFER.currency,
    subscription: null,
    metadata: { clerk_user_id: 'user_1', plan: 'pro' },
    total_details: { amount_discount: 0 },
    line_items: {
      data: [
        {
          quantity: 1,
          price: {
            id: PRICE,
            unit_amount: PRO.amountCents,
            currency: OFFER.currency,
            recurring: { interval: PRO.interval, interval_count: 1 },
          },
        },
      ],
    },
    ...overrides,
  };
}

function fakeStripe(first: LiveCheckoutSession = openSession()) {
  let state: LiveCheckoutSession = first;
  const expire = vi.fn(async () => {
    state = { ...state, status: 'expired' };
  });
  const stripe: LiveCheckoutStripe = {
    retrieve: vi.fn(async () => state),
    expire,
  };
  return { stripe, expire };
}

function fakeFetch(
  checkout: {
    status?: number;
    body?: unknown;
    lock?: ReturnType<typeof lockBody>;
  } = {}
): typeof fetch {
  const lock = checkout.lock ?? lockBody();
  return (async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/stripe/pricing-options') {
      return Response.json(pricingBody());
    }
    if (url.pathname === '/api/billing/price-lock') return Response.json(lock);
    if (url.pathname === '/api/stripe/checkout' && init?.method === 'POST') {
      const headers = init.headers as Record<string, string>;
      expect(headers.cookie).toBe('session=fixture');
      expect(headers.origin).toBe(ORIGIN);
      expect(JSON.parse(String(init.body))).toEqual({
        priceId: lock.priceLock.month.priceId,
      });
      return Response.json(
        checkout.body ?? {
          sessionId: SESSION,
          url: `https://checkout.stripe.com/c/pay/${SESSION}`,
        },
        { status: checkout.status ?? 200 }
      );
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'live-checkout-'));
  const statePath = join(dir, 'state.json');
  writeFileSync(
    statePath,
    JSON.stringify({
      cookies: [
        {
          name: 'session',
          value: 'fixture',
          domain: 'jovie-abc123-jovie.vercel.app',
          path: '/',
        },
        { name: 'other', value: 'x', domain: 'elsewhere.example', path: '/' },
      ],
    })
  );
  const stepsFile = join(dir, 'steps.jsonl');
  vi.stubEnv('PROD_CERT_STEPS_FILE', stepsFile);
  const env = {};
  const argv = ['--origin', ORIGIN, '--storage-state', statePath];
  const steps = () =>
    readFileSync(stepsFile, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
  return { argv, env, steps };
}

describe('canonicalProPriceId', () => {
  it('returns the one payable monthly Pro price', () => {
    expect(canonicalProPriceId(pricingBody())).toBe(PRICE);
  });

  it('rejects a Pro option off the canonical amount', () => {
    expect(() => canonicalProPriceId(pricingBody({ amount: 999 }))).toThrow(
      new RegExp(`canonical is ${PRO.amountCents}`)
    );
  });
});

describe('payableProPrice', () => {
  it('returns the list price for someone locked at it', () => {
    expect(payableProPrice(lockBody(), PRICE)).toEqual(LIST);
  });

  it('returns the earlier price for someone who signed up at it', () => {
    expect(
      payableProPrice(lockBody(EARLIER, 'pro-2026-10-20-m12'), PRICE)
    ).toEqual(EARLIER);
  });

  it('rejects an unregistered version, an amount off its version and a stray list id', () => {
    expect(() => payableProPrice(lockBody(LIST, 'pro-unknown'), PRICE)).toThrow(
      /no registered monthly price/
    );
    expect(() => payableProPrice(lockBody(EARLIER), PRICE)).toThrow(
      /price-lock lists 1200/
    );
    expect(() =>
      payableProPrice(lockBody({ ...LIST, priceId: 'price_x' }), PRICE)
    ).toThrow(/price-lock is on price_x/);
    expect(() => payableProPrice({}, PRICE)).toThrow(/version missing/);
  });
});

describe('liveSessionProblems', () => {
  it('accepts an open live session on the canonical price', () => {
    expect(liveSessionProblems(openSession(), LIST)).toEqual([]);
  });

  it('flags test mode, a wrong price and a discount', () => {
    const problems = liveSessionProblems(
      openSession({
        livemode: false,
        amount_subtotal: 900,
        total_details: { amount_discount: 300 },
      }),
      { ...LIST, priceId: 'price_other' }
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        'session is not live mode',
        'line item price price_live_pro is not price_other',
        `subtotal 900 is not ${PRO.amountCents}`,
        'session applies a discount the offer does not',
      ])
    );
  });
});

describe('main', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opens, checks and expires the live session, recording one passed step', async () => {
    const { argv, env, steps } = setup();
    const { stripe, expire } = fakeStripe();
    const code = await main(argv, env, { stripe, fetchImpl: fakeFetch() });
    expect(code).toBe(0);
    expect(expire).toHaveBeenCalledWith(SESSION);
    const [capabilities, step] = steps();
    expect(capabilities).toEqual({
      kind: 'capabilities',
      surface: 'checkout',
      ids: [LIVE_CHECKOUT_CHECK_ID],
    });
    expect(step).toMatchObject({
      surface: 'checkout',
      id: LIVE_CHECKOUT_CHECK_ID,
      status: 'passed',
    });
    expect(step.summary).toContain('expired unpaid; nothing charged');
    expect(step.summary).not.toContain(SESSION);
  });

  it('checks an identity locked at the earlier price against that price, not the list', async () => {
    const { argv, env, steps } = setup();
    const lock = lockBody(EARLIER, 'pro-2026-10-20-m12');
    const wrong = fakeStripe();
    expect(
      await main(argv, env, {
        stripe: wrong.stripe,
        fetchImpl: fakeFetch({ lock }),
      })
    ).toBe(1);
    expect(wrong.expire).toHaveBeenCalledWith(SESSION);
    expect(steps()[1].summary).toContain('is not price_live_earlier');
  });

  it('still expires a session that fails the price check', async () => {
    const { argv, env, steps } = setup();
    const { stripe, expire } = fakeStripe(
      openSession({ amount_subtotal: 2400 })
    );
    const code = await main(argv, env, { stripe, fetchImpl: fakeFetch() });
    expect(code).toBe(1);
    expect(expire).toHaveBeenCalledWith(SESSION);
    expect(steps()[1]).toMatchObject({ status: 'failed' });
    expect(steps()[1].summary).toContain(
      `subtotal 2400 is not ${PRO.amountCents}`
    );
  });

  it('fails when the smoke identity is already subscribed, without touching Stripe', async () => {
    const { argv, env, steps } = setup();
    const { stripe, expire } = fakeStripe();
    const code = await main(argv, env, {
      stripe,
      fetchImpl: fakeFetch({
        body: {
          sessionId: 'bps_1',
          url: 'https://billing.stripe.com/p/1',
          alreadySubscribed: true,
        },
      }),
    });
    expect(code).toBe(1);
    expect(expire).not.toHaveBeenCalled();
    expect(steps()[1].summary).toContain('already has a paid plan');
  });

  it('fails a test-mode session id instead of certifying it as live', async () => {
    const { argv, env, steps } = setup();
    const { stripe, expire } = fakeStripe();
    const code = await main(argv, env, {
      stripe,
      fetchImpl: fakeFetch({
        body: {
          sessionId: 'cs_test_123',
          url: 'https://checkout.stripe.com/c/pay/cs_test_123',
        },
      }),
    });
    expect(code).toBe(1);
    expect(expire).not.toHaveBeenCalled();
    expect(steps()[1].summary).toContain('not a live Checkout Session');
  });

  it('records blocked, not failed, without a signed-in session or live key', async () => {
    const { env, steps } = setup();
    expect(
      await main(['--origin', ORIGIN], env, { stripe: fakeStripe().stripe })
    ).toBe(0);
    expect(steps()[1]).toMatchObject({ status: 'blocked' });
  });

  it('records blocked without a live key', async () => {
    const { argv, env, steps } = setup();
    expect(await main(argv, env, { fetchImpl: fakeFetch() })).toBe(0);
    expect(steps()[1]).toMatchObject({ status: 'blocked' });
    expect(steps()[1].summary).toContain('STRIPE_SECRET_KEY');
  });

  it('fails a test-mode key instead of certifying live Checkout', async () => {
    const { argv, steps } = setup();
    const code = await main(
      argv,
      { STRIPE_SECRET_KEY: 'sk_test_123' },
      {
        fetchImpl: fakeFetch(),
      }
    );
    expect(code).toBe(1);
    expect(steps()[1]).toMatchObject({ status: 'failed' });
    expect(() => liveStripe('sk_test_123')).toThrow(/not a live-mode key/);
  });
});
