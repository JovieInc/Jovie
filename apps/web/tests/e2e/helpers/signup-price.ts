import { neon } from '@neondatabase/serverless';
import { expect, type Page } from '@playwright/test';
import type Stripe from 'stripe';
import { formatAmountNoCents } from '@/lib/utils/format-number';
import {
  isNavigatedHttpPage,
  vercelProtectionBypassHeaders,
} from './billing-status';

/**
 * What Pro cost on the day an artist signed up, written out here on purpose.
 *
 * The product keeps artists at their signup price (`price-versions.ts`).
 * A walk that asked the product for the expected amount would agree with any
 * wrong charge, so this table is the walk's own record. A price change adds a
 * row; `signup-price.test.ts` fails until the last row is today's price.
 */
const PRO_CENTS_BY_SIGNUP_DAY = [
  { from: '2026-10-20', cents: 1200 },
  { from: '2026-12-25', cents: 2000 },
] as const;

/** `signupDay` is the account's UTC creation day, `YYYY-MM-DD`. */
export function expectedProCentsForSignupDay(signupDay: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(signupDay)) {
    throw new Error(`Signup day must be YYYY-MM-DD, received "${signupDay}"`);
  }
  const row = PRO_CENTS_BY_SIGNUP_DAY.findLast(r => r.from <= signupDay);
  if (!row) {
    throw new Error(`No recorded Pro price for a signup on ${signupDay}`);
  }
  return row.cents;
}

/** The same price as checkout shows it, such as `$12`. */
export function proAmountForSignupDay(signupDay: string): string {
  return formatAmountNoCents(expectedProCentsForSignupDay(signupDay));
}

/**
 * The day whose price an account keeps. That is its signup day, except for an
 * account older than the first recorded price: the product keeps those at the
 * price of the day it first recorded one for them (lib/billing/README.md).
 */
export function priceDayFor(
  signupDay: string,
  recordedDay: string | null
): string {
  const [{ from: firstPriceDay }] = PRO_CENTS_BY_SIGNUP_DAY;
  if (signupDay >= firstPriceDay) return signupDay;
  if (!recordedDay) {
    throw new Error(
      `An account from ${signupDay} predates the first price and has none recorded`
    );
  }
  return recordedDay;
}

/** Reads one account's signup day from the database the walked surface uses. */
export async function readSignupDay(email: string): Promise<string> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('Reading a signup day needs DATABASE_URL');
  const rows = await neon(databaseUrl)`
    SELECT to_char(created_at, 'YYYY-MM-DD') AS day
    FROM users
    WHERE email = ${email}
  `;
  const day = rows.length === 1 ? rows[0]?.day : null;
  if (typeof day !== 'string') {
    throw new Error(`Expected one walk account, found ${rows.length}`);
  }
  return day;
}

/** Reads the day whose price one account keeps, for accounts of any age. */
export async function readPriceDay(email: string): Promise<string> {
  const signupDay = await readSignupDay(email);
  const rows = await neon(process.env.DATABASE_URL?.trim() ?? '')`
    SELECT to_char(price_locks.locked_at, 'YYYY-MM-DD') AS day
    FROM price_locks
    JOIN users ON users.id = price_locks.user_id
    WHERE users.email = ${email}
  `;
  const recordedDay = rows[0]?.day;
  return priceDayFor(
    signupDay,
    typeof recordedDay === 'string' ? recordedDay : null
  );
}

/** The monthly price the signed-in account is quoted in the app. */
export async function readQuotedMonthlyCents(page: Page): Promise<number> {
  // Same origin rule as getBillingStatus: the page's own once it has one.
  const path = '/api/billing/price-lock';
  const response = isNavigatedHttpPage(page.url())
    ? await page.request.get(`${new URL(page.url()).origin}${path}`)
    : await page.request.get(path, {
        headers: vercelProtectionBypassHeaders(),
      });
  expect(response.ok()).toBe(true);
  const { priceLock } = (await response.json()) as {
    priceLock?: { month?: { amountCents?: number; currency?: string } | null };
  };
  expect(priceLock?.month?.currency).toBe('usd');
  return priceLock?.month?.amountCents ?? Number.NaN;
}

/** Fails unless Checkout charges exactly `cents` a month; returns its price id. */
export function requireChargedPrice(
  session: Stripe.Checkout.Session,
  cents: number
): string {
  const items = session.line_items?.data ?? [];
  const price = items[0]?.price;
  if (
    session.livemode !== false ||
    session.currency !== 'usd' ||
    session.amount_total !== cents ||
    items.length !== 1 ||
    !price ||
    price.unit_amount !== cents ||
    price.recurring?.interval !== 'month'
  ) {
    throw new Error(
      `TEST Checkout must charge ${cents} cents a month, received ${session.amount_total}`
    );
  }
  return price.id;
}

/**
 * Holds one TEST Checkout to the signup-day price: the walk works the price
 * out from the account's own signup day, then the app's quote and the charge
 * must both equal it. New artists at today's price: original-checkout-proof.
 */
export async function requireSignupPriceCheckout(
  page: Page,
  stripeClient: Stripe,
  email: string,
  sessionId: string
): Promise<{ session: Stripe.Checkout.Session; chargedPriceId: string }> {
  const signupDay = await readSignupDay(email);
  const cents = expectedProCentsForSignupDay(signupDay);
  console.log(`[signup-price] signed up ${signupDay}, expects ${cents} cents`);
  expect(await readQuotedMonthlyCents(page)).toBe(cents);
  const session = await stripeClient.checkout.sessions.retrieve(sessionId, {
    expand: ['line_items.data.price'],
  });
  return { session, chargedPriceId: requireChargedPrice(session, cents) };
}
