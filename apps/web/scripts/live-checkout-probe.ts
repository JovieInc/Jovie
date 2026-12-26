#!/usr/bin/env tsx
/**
 * Live Pro Checkout probe (JOV-17791): proves a landed production deployment
 * opens a LIVE Stripe Checkout Session on the canonical Pro price and amount,
 * then expires it before anyone can pay.
 *
 * Signed in as the sanctioned production smoke identity (the auth smoke's
 * saved storage state), it:
 *   1. reads the payable Pro option from /api/stripe/pricing-options and
 *      checks it against the canonical offer (lib/billing/offer), then reads
 *      the identity's own price lock: a person keeps the price they signed up
 *      at, so an identity locked before a list price change pays that one;
 *   2. POSTs /api/stripe/checkout for that person's price, the same request
 *      the upgrade control sends;
 *   3. retrieves the session with the live key and checks it is a live,
 *      open, unpaid subscription session for exactly that price and amount;
 *   4. expires the session and reads it back as expired.
 * No card is entered and no payment is attempted, so nothing is charged. The
 * full payment, webhook and entitlement walk runs in Stripe TEST mode on
 * staging for the same SHA (staging-checkout-certification.yml).
 *
 * Usage: tsx scripts/live-checkout-probe.ts --origin <exact deployment>
 *          [--storage-state <playwright.json>]
 * Env: STRIPE_SECRET_KEY (live), PROD_CERT_STEPS_FILE, EXPECTED_* evidence.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { OFFER } from '@/lib/billing/offer';
import { PRICE_VERSIONS } from '@/lib/billing/price-versions';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from '../tests/e2e/utils/prod-cert-steps';

export const LIVE_CHECKOUT_CHECK_ID = 'checkout-live-session-no-charge';

interface StoredCookie {
  readonly name: string;
  readonly value: string;
  readonly domain: string;
  readonly path?: string;
}

export interface LiveCheckoutSession {
  readonly id: string;
  readonly livemode: boolean;
  readonly mode: string | null;
  readonly status: string | null;
  readonly payment_status: string;
  readonly amount_subtotal: number | null;
  readonly automatic_tax?: { enabled: boolean; status?: string | null };
  readonly billing_address_collection?: string | null;
  readonly currency: string | null;
  readonly subscription?: unknown;
  readonly metadata?: Record<string, string> | null;
  readonly total_details?: { amount_discount?: number | null } | null;
  readonly line_items?: {
    readonly data: ReadonlyArray<{
      readonly quantity?: number | null;
      readonly price?: {
        readonly id: string;
        readonly unit_amount: number | null;
        readonly currency: string;
        readonly recurring?: {
          readonly interval: string;
          readonly interval_count: number;
        } | null;
      } | null;
    }>;
  } | null;
}

export interface LiveCheckoutStripe {
  retrieve(sessionId: string): Promise<LiveCheckoutSession>;
  expire(sessionId: string): Promise<void>;
}

const PRO = OFFER.plans.pro;
const CHECKOUT_HOST = 'checkout.stripe.com';

function cookieHeader(cookies: readonly StoredCookie[], url: URL): string {
  return cookies
    .filter(cookie => {
      const domain = cookie.domain.replace(/^\./, '');
      return (
        (url.hostname === domain || url.hostname.endsWith(`.${domain}`)) &&
        url.pathname.startsWith(cookie.path ?? '/')
      );
    })
    .map(cookie => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

/** The payable monthly Pro option, judged against the canonical offer. */
export function canonicalProPriceId(body: unknown): string {
  const record = body as { pricingOptions?: unknown; options?: unknown };
  const options = (
    Array.isArray(body)
      ? body
      : Array.isArray(record?.pricingOptions)
        ? record.pricingOptions
        : Array.isArray(record?.options)
          ? record.options
          : []
  ) as Array<Record<string, unknown>>;
  const pro = options.filter(
    option =>
      option?.description === PRO.displayName &&
      option?.interval === PRO.interval &&
      typeof option?.priceId === 'string' &&
      option.priceId.length > 0
  );
  if (pro.length !== 1) {
    throw new Error(
      `pricing-options lists ${pro.length} payable monthly ${PRO.displayName} options, expected exactly one`
    );
  }
  const [option] = pro;
  if (option.amount !== PRO.amountCents || option.currency !== OFFER.currency) {
    throw new Error(
      `pricing-options lists ${PRO.displayName} at ${String(option.amount)} ${String(option.currency)}, canonical is ${PRO.amountCents} ${OFFER.currency}`
    );
  }
  return option.priceId as string;
}

/** The one price this signed-in person must be charged. */
export interface PayablePro {
  readonly priceId: string;
  readonly amountCents: number;
}

/**
 * The identity's locked monthly price. It must be a registered price version,
 * and one locked at the current list amount must be on the listed Stripe price.
 */
export function payableProPrice(
  body: unknown,
  listPriceId: string
): PayablePro {
  const lock = (
    body as {
      priceLock?: {
        priceVersionId?: unknown;
        month?: Record<string, unknown> | null;
      };
    } | null
  )?.priceLock;
  const month = lock?.month;
  const version = PRICE_VERSIONS.find(v => v.id === lock?.priceVersionId);
  if (!month || !version) {
    throw new Error(
      `price-lock returned no registered monthly price (version ${String(lock?.priceVersionId ?? 'missing')})`
    );
  }
  const amountCents = Math.round(version.monthlyUsd * 100);
  if (
    typeof month.priceId !== 'string' ||
    !month.priceId ||
    month.amountCents !== amountCents ||
    month.currency !== OFFER.currency ||
    month.interval !== PRO.interval
  ) {
    throw new Error(
      `price-lock lists ${String(month.amountCents)} ${String(month.currency)}/${String(month.interval)}, version ${version.id} is ${amountCents} ${OFFER.currency}/${PRO.interval}`
    );
  }
  if (amountCents === PRO.amountCents && month.priceId !== listPriceId) {
    throw new Error(
      `price-lock is on ${month.priceId}, the listed ${PRO.displayName} price is ${listPriceId}`
    );
  }
  return { priceId: month.priceId, amountCents };
}

/** Every way the live session differs from the price this person is owed. */
export function liveSessionProblems(
  session: LiveCheckoutSession,
  { priceId, amountCents }: PayablePro
): string[] {
  const problems: string[] = [];
  if (session.livemode !== true) problems.push('session is not live mode');
  if (session.mode !== OFFER.checkout.mode)
    problems.push(`mode is ${session.mode}, not ${OFFER.checkout.mode}`);
  if (session.status !== 'open')
    problems.push(`session status is ${session.status}, not open`);
  if (session.payment_status !== 'unpaid')
    problems.push(`payment_status is ${session.payment_status}, not unpaid`);
  if (session.subscription)
    problems.push('session already carries a subscription');
  if (!session.metadata?.clerk_user_id)
    problems.push('session carries no owning user');
  if (session.metadata?.plan !== 'pro')
    problems.push(
      `session plan is ${session.metadata?.plan ?? 'missing'}, not pro`
    );
  const items = session.line_items?.data ?? [];
  if (items.length !== 1) {
    problems.push(`session has ${items.length} line items, expected 1`);
  } else {
    const [item] = items;
    const price = item.price;
    if (item.quantity !== 1) problems.push(`quantity is ${item.quantity}`);
    if (price?.id !== priceId)
      problems.push(
        `line item price ${price?.id ?? 'missing'} is not ${priceId}`
      );
    if (price?.unit_amount !== amountCents)
      problems.push(
        `unit amount ${price?.unit_amount ?? 'missing'} is not ${amountCents}`
      );
    if (price?.currency !== OFFER.currency)
      problems.push(
        `currency ${price?.currency ?? 'missing'} is not ${OFFER.currency}`
      );
    if (
      price?.recurring?.interval !== PRO.interval ||
      price.recurring.interval_count !== PRO.intervalCount
    )
      problems.push(
        `recurrence is ${price?.recurring?.interval_count ?? '?'} ${price?.recurring?.interval ?? 'none'}, not ${PRO.intervalCount} ${PRO.interval}`
      );
  }
  // An open unpaid session can still be waiting for location inputs.
  if (
    session.automatic_tax?.enabled &&
    (session.billing_address_collection !== 'required' ||
      session.automatic_tax.status === 'failed')
  )
    problems.push('automatic tax lacks a required billing address or failed');
  if (session.amount_subtotal !== amountCents)
    problems.push(
      `subtotal ${session.amount_subtotal ?? 'missing'} is not ${amountCents}`
    );
  if ((session.total_details?.amount_discount ?? 0) !== 0)
    problems.push('session applies a discount the offer does not');
  return problems;
}

export async function runLiveCheckoutProbe(options: {
  readonly origin: string;
  readonly cookies: readonly StoredCookie[];
  readonly stripe: LiveCheckoutStripe;
  readonly bypassSecret?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<string> {
  const { origin, cookies, stripe, bypassSecret } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = (url: URL): Record<string, string> => ({
    'user-agent': 'jovie-prod-cert/1 (+synthetic)',
    ...(bypassSecret ? { 'x-vercel-protection-bypass': bypassSecret } : {}),
    cookie: cookieHeader(cookies, url),
  });

  const pricingUrl = new URL('/api/stripe/pricing-options', origin);
  const pricing = await fetchImpl(pricingUrl, {
    headers: headers(pricingUrl),
    signal: AbortSignal.timeout(20_000),
  });
  if (pricing.status !== 200)
    throw new Error(`pricing-options HTTP ${pricing.status}`);
  const listPriceId = canonicalProPriceId(await pricing.json());

  const lockUrl = new URL('/api/billing/price-lock', origin);
  const lock = await fetchImpl(lockUrl, {
    headers: headers(lockUrl),
    signal: AbortSignal.timeout(20_000),
  });
  if (lock.status !== 200) throw new Error(`price-lock HTTP ${lock.status}`);
  const payable = payableProPrice(await lock.json(), listPriceId);
  const { priceId } = payable;

  const checkoutUrl = new URL('/api/stripe/checkout', origin);
  const created = await fetchImpl(checkoutUrl, {
    method: 'POST',
    headers: {
      ...headers(checkoutUrl),
      'content-type': 'application/json',
      origin,
    },
    body: JSON.stringify({ priceId }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = (await created.json().catch(() => null)) as {
    sessionId?: unknown;
    url?: unknown;
    alreadySubscribed?: unknown;
    error?: unknown;
  } | null;
  if (created.status !== 200) {
    throw new Error(
      `POST /api/stripe/checkout HTTP ${created.status}${typeof payload?.error === 'string' ? ` (${payload.error})` : ''}`
    );
  }
  if (payload?.alreadySubscribed === true) {
    throw new Error(
      'the production smoke identity already has a paid plan, so checkout returned the billing portal; the live session check needs a free account'
    );
  }
  const sessionId =
    typeof payload?.sessionId === 'string' ? payload.sessionId : '';
  if (!sessionId.startsWith('cs_live_')) {
    throw new Error(
      `checkout returned ${sessionId ? `a ${sessionId.slice(0, 8)} session` : 'no session id'}, not a live Checkout Session`
    );
  }
  const hostedUrl =
    typeof payload?.url === 'string' ? new URL(payload.url) : null;
  const short = `…${sessionId.slice(-6)}`;

  const problems: string[] = [];
  if (hostedUrl?.host !== CHECKOUT_HOST)
    problems.push(
      `hosted URL is on ${hostedUrl?.host ?? 'nothing'}, not ${CHECKOUT_HOST}`
    );
  let expired = false;
  try {
    const opened = await stripe.retrieve(sessionId);
    if (opened.id !== sessionId)
      throw new Error(`Stripe returned session ${opened.id} for ${short}`);
    problems.push(...liveSessionProblems(opened, payable));
  } finally {
    const current = await stripe.retrieve(sessionId);
    if (current.status === 'open') await stripe.expire(sessionId);
    const after = await stripe.retrieve(sessionId);
    expired = after.status === 'expired' && after.payment_status === 'unpaid';
  }
  if (!expired)
    problems.push(`session ${short} did not read back as expired and unpaid`);
  if (problems.length > 0) {
    throw new Error(`live session ${short}: ${problems.join('; ')}`);
  }
  return `live session ${short} opened on ${priceId} at ${payable.amountCents} ${OFFER.currency}/${PRO.interval} (list ${PRO.amountCents}), then expired unpaid; nothing charged`;
}

export function liveStripe(key: string | undefined): LiveCheckoutStripe {
  if (!key || !/^(sk|rk)_live_/.test(key)) {
    throw new Error(
      'STRIPE_SECRET_KEY is not a live-mode key; refusing to certify live Checkout'
    );
  }
  const client = new Stripe(key);
  return {
    retrieve: async (id): Promise<LiveCheckoutSession> =>
      client.checkout.sessions.retrieve(id, {
        expand: ['line_items.data.price'],
      }),
    expire: async id => {
      await client.checkout.sessions.expire(id);
    },
  };
}

function argument(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

function readCookies(path: string | undefined): StoredCookie[] | null {
  if (!path) return null;
  try {
    return (
      (JSON.parse(readFileSync(path, 'utf8')) as { cookies?: StoredCookie[] })
        .cookies ?? null
    );
  } catch {
    return null;
  }
}

/** Records the step; resolves to the process exit code. */
export async function main(
  argv: readonly string[] = process.argv.slice(2),
  env: Readonly<Record<string, string | undefined>> = process.env,
  deps: { stripe?: LiveCheckoutStripe | null; fetchImpl?: typeof fetch } = {}
): Promise<number> {
  recordCertCapabilities({ checkout: ['checkout-live-session-no-charge'] });
  const origin = new URL(argument(argv, '--origin') ?? '').origin;
  const cookies = readCookies(argument(argv, '--storage-state'));
  let line: string;
  let code = 0;
  try {
    const injected = deps.stripe;
    const blocked = !cookies?.length
      ? 'no signed-in production session from the auth smoke; the live Checkout session was not opened'
      : injected === null || (injected === undefined && !env.STRIPE_SECRET_KEY)
        ? 'live Stripe key (STRIPE_SECRET_KEY in Doppler jovie-web/prd) is not available to this run'
        : null;
    if (blocked || !cookies) {
      certStepBlocked(
        'checkout',
        'checkout-live-session-no-charge',
        blocked ?? '',
        'environment'
      );
      line = `BLOCKED ${LIVE_CHECKOUT_CHECK_ID}: ${blocked}`;
    } else {
      const summary = await certStep(
        'checkout',
        'checkout-live-session-no-charge',
        () =>
          runLiveCheckoutProbe({
            origin,
            cookies,
            stripe: injected ?? liveStripe(env.STRIPE_SECRET_KEY),
            bypassSecret: env.PLAYWRIGHT_VERCEL_BYPASS_SECRET,
            fetchImpl: deps.fetchImpl,
          }),
        value => value
      );
      line = `PASSED ${LIVE_CHECKOUT_CHECK_ID}: ${summary}`;
    }
  } catch (error) {
    const reason = String(error instanceof Error ? error.message : error).split(
      '\n'
    )[0];
    line = `FAILED ${LIVE_CHECKOUT_CHECK_ID}: ${reason}`;
    console.error(`::error::live Pro Checkout check failed: ${reason}`);
    code = 1;
  }
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      `### Live Pro Checkout (no charge)\n\n${line}\n`
    );
  }
  return code;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      console.error(
        `::error::live checkout probe crashed: ${error instanceof Error ? error.message : String(error)}`
      );
      process.exitCode = 1;
    }
  );
}
