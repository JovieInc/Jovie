import 'server-only';
import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { type PriceLockRow, priceLocks } from '@/lib/db/schema/billing';
import { captureError } from '@/lib/error-tracking';
import { getPriceMappingDetails } from '@/lib/stripe/config';
import { SUPERSEDED_PRO_PRICE_IDS } from '@/lib/stripe/price-id-mapping';
import { getStripePriceIds } from '@/lib/stripe/price-ids';
import { logger } from '@/lib/utils/logger';
import {
  LockedPriceUnavailable,
  resolveCheckoutPrice,
} from './price-lock-checkout';
import {
  buildPriceLockFromSubscriptionPrice,
  buildPriceLockSnapshot,
  PRICE_VERSIONS,
  type PriceLockSnapshot,
  type PriceLockSource,
  type StripePriceIdSnapshot,
} from './price-versions';
/** Ids the list price checks out with right now (env, via the one reader). */
export function getListStripePriceIds(): StripePriceIdSnapshot {
  const ids = getStripePriceIds();
  return {
    monthly: ids.artistVisibilityProMonthly ?? null,
    yearly: ids.proAnnual || ids.proYearly || null,
  };
}
export function rowToSnapshot(row: PriceLockRow): PriceLockSnapshot {
  return {
    plan: row.plan as PriceLockSnapshot['plan'],
    priceVersionId: row.priceVersionId,
    currency: row.currency,
    monthlyAmountCents: row.monthlyAmountCents,
    yearlyAmountCents: row.yearlyAmountCents,
    stripePriceIdMonthly: row.stripePriceIdMonthly,
    stripePriceIdYearly: row.stripePriceIdYearly,
    source: row.source as PriceLockSource,
    lockedAt: row.lockedAt.toISOString(),
  };
}
function snapshotToValues(snapshot: PriceLockSnapshot) {
  return { ...snapshot, lockedAt: new Date(snapshot.lockedAt) };
}
export async function getPriceLockForUser(
  userId: string,
  client: DbOrTransaction = db
): Promise<PriceLockSnapshot | null> {
  const [row] = await client
    .select()
    .from(priceLocks)
    .where(eq(priceLocks.userId, userId))
    .limit(1);
  return row ? rowToSnapshot(row) : null;
}
// A failed provisioning hook may be retried after a price change. Only
// follow a retirement in reverse within this environment's own price lineage.
function signupSnapshot(source: PriceLockSource, now: Date, createdAt?: Date) {
  const ids = getListStripePriceIds();
  const day = createdAt?.toISOString().slice(0, 10);
  const version = day && PRICE_VERSIONS.findLast(v => v.introducedOn <= day);
  const current = buildPriceLockSnapshot({ source, now, stripePriceIds: ids });
  if (!version || version.id === current.priceVersionId) {
    return current;
  }
  const previous = Object.entries(SUPERSEDED_PRO_PRICE_IDS).find(
    ([key, next]) => {
      const mapping = getPriceMappingDetails(key);
      return (
        next === ids.monthly &&
        mapping?.plan === version.plan &&
        mapping.interval === 'month' &&
        mapping.currency === version.currency &&
        mapping.amount === version.monthlyUsd * 100
      );
    }
  );
  if (!previous) throw new LockedPriceUnavailable();
  return buildPriceLockSnapshot({
    source,
    now,
    currentId: version.id,
    stripePriceIds: { monthly: previous[0], yearly: null },
  });
}
/**
 * A lock first written after a price change can hold the later price, and
 * checkout refuses it. Put back the price of the signup day when this
 * environment can prove it. Never raises a price or touches a subscriber.
 */
async function honorSignupPrice(
  userId: string,
  lock: PriceLockSnapshot,
  client: DbOrTransaction
): Promise<PriceLockSnapshot> {
  if (
    lock.source === 'backfill_subscription' ||
    lock.priceVersionId === PRICE_VERSIONS[0]?.id
  )
    return lock;
  const [owner] = await client
    .select({
      createdAt: users.createdAt,
      subscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner?.createdAt || owner.subscriptionId) return lock;
  let promised: PriceLockSnapshot;
  try {
    promised = signupSnapshot(
      lock.source,
      new Date(lock.lockedAt),
      owner.createdAt
    );
  } catch (error) {
    // Unprovable: keep the lock as it is, so checkout still refuses it.
    if (error instanceof LockedPriceUnavailable) return lock;
    throw error;
  }
  if (
    promised.monthlyAmountCents === null ||
    lock.monthlyAmountCents === null ||
    promised.monthlyAmountCents >= lock.monthlyAmountCents
  )
    return lock;
  await client
    .update(priceLocks)
    .set(snapshotToValues(promised))
    .where(
      and(
        eq(priceLocks.userId, userId),
        eq(priceLocks.priceVersionId, lock.priceVersionId)
      )
    );
  return (await getPriceLockForUser(userId, client)) ?? lock;
}
/** Existing lock, else the current version snapshotted; idempotent, first write wins. */
export async function ensurePriceLockForUser(
  userId: string,
  source: PriceLockSource,
  client: DbOrTransaction = db,
  now = new Date()
): Promise<PriceLockSnapshot> {
  const existing = await getPriceLockForUser(userId, client);
  if (existing) return honorSignupPrice(userId, existing, client);
  // Snapshot an existing subscriber before the daily backfill can race first access.
  const [subscriber] = await client
    .select({
      createdAt: users.createdAt,
      subscriptionId: users.stripeSubscriptionId,
      priceId: users.stripePriceId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const mapping = subscriber?.priceId
    ? getPriceMappingDetails(subscriber.priceId)
    : null;
  if (subscriber?.subscriptionId && (!subscriber.priceId || !mapping)) {
    throw new Error('Cannot preserve an unknown subscriber price');
  }
  const snapshot =
    subscriber?.subscriptionId && mapping?.plan === 'pro'
      ? snapshotFromSubscriptionPriceId(subscriber.priceId!, now)!
      : signupSnapshot(source, now, subscriber?.createdAt);
  await client
    .insert(priceLocks)
    .values({ ...snapshotToValues(snapshot), userId })
    .onConflictDoNothing();
  const created = await getPriceLockForUser(userId, client);
  if (!created) throw new Error('price lock insert did not persist');
  return created;
}
/** For provisioning hooks: never fails sign-in; checkout re-ensures and fails closed. */
export async function ensurePriceLockForUserSafely(
  userId: string,
  source: PriceLockSource
): Promise<void> {
  try {
    await ensurePriceLockForUser(userId, source);
  } catch (error) {
    logger.warn('[price-lock] ensure failed', error);
    await captureError('Price lock ensure failed', error, {
      operation: 'ensurePriceLockForUserSafely',
      source,
    });
  }
}
/** Lock for a live subscription's price, or null when the price is unmapped. */
export function snapshotFromSubscriptionPriceId(
  stripePriceId: string,
  now = new Date()
): PriceLockSnapshot | null {
  const mapping = getPriceMappingDetails(stripePriceId);
  if (!mapping || mapping.plan !== 'pro') return null;
  return buildPriceLockFromSubscriptionPrice({
    stripePriceId,
    plan: 'pro',
    amountCents: mapping.amount,
    interval: mapping.interval,
    currency: mapping.currency,
    now,
  });
}
/** Idempotent backfill: paying subscribers lock at the price they pay today. */
export async function backfillSubscriberPriceLocks(
  client: DbOrTransaction = db,
  now = new Date(),
  limit = 5000
) {
  const rows = await client
    .select({ id: users.id, priceId: users.stripePriceId })
    .from(users)
    .leftJoin(priceLocks, eq(priceLocks.userId, users.id))
    .where(
      and(
        isNull(priceLocks.id),
        drizzleSql`${users.stripeSubscriptionId} IS NOT NULL`,
        drizzleSql`${users.stripePriceId} IS NOT NULL`
      )
    )
    .limit(limit);
  let created = 0;
  const unmapped: string[] = [];
  for (const row of rows) {
    if (!row.priceId) continue;
    const snapshot = snapshotFromSubscriptionPriceId(row.priceId, now);
    if (!snapshot) {
      unmapped.push(row.id);
      continue;
    }
    const inserted = await client
      .insert(priceLocks)
      .values({ ...snapshotToValues(snapshot), userId: row.id })
      .onConflictDoNothing()
      .returning({ id: priceLocks.id });
    created += inserted.length;
  }
  const scanned = rows.length;
  return { scanned, created, unmapped: unmapped as readonly string[] } as const;
}
/** The price charged for a requested price id; creates the lock or fails closed. */
export async function resolveCheckoutPriceForUser(
  userId: string,
  requestedPriceId: string
) {
  try {
    const lock = await ensurePriceLockForUser(userId, 'checkout');
    const requestedMapping = getPriceMappingDetails(requestedPriceId);
    // Retired aliases may describe a different product with the same entitlement.
    if (
      requestedMapping?.legacy &&
      requestedPriceId !== lock.stripePriceIdMonthly &&
      requestedPriceId !== lock.stripePriceIdYearly
    )
      throw new LockedPriceUnavailable();
    const decision = resolveCheckoutPrice({
      requestedPriceId,
      requestedMapping,
      lock,
    });
    if (decision.kind !== 'locked') throw new LockedPriceUnavailable();
    const { expectation } = decision;
    if (
      decision.priceId === requestedPriceId &&
      requestedMapping &&
      requestedMapping.amount !== expectation.amountCents
    )
      throw new LockedPriceUnavailable();
    const version = PRICE_VERSIONS.find(v => v.id === lock.priceVersionId);
    if (lock.source !== 'backfill_subscription') {
      if (!version) throw new LockedPriceUnavailable();
      if (
        expectation.currency !== version.currency ||
        expectation.amountCents !==
          (expectation.interval === 'month'
            ? version.monthlyUsd
            : (version.yearlyUsd ?? 0)) *
            100
      )
        throw new LockedPriceUnavailable();
      // A lock already written on first access may postdate the signup offer.
      if (version !== PRICE_VERSIONS[0]) {
        const [owner] = await db
          .select({ createdAt: users.createdAt })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (!owner) throw new LockedPriceUnavailable();
        const day = owner.createdAt.toISOString().slice(0, 10);
        const signup = PRICE_VERSIONS.findLast(v => v.introducedOn <= day);
        if (signup && signup.introducedOn < version.introducedOn)
          throw new LockedPriceUnavailable();
      }
    }
    return { decision, lock } as const;
  } catch (error) {
    await captureError('Locked checkout price unavailable', error, {
      operation: 'resolveCheckoutPriceForUser',
    });
    throw new LockedPriceUnavailable();
  }
}

/** Server quote for onboarding. Uses the same authenticated app user and offer as checkout. */
export async function getCheckoutAmountForUser(
  userId: string,
  requestedPriceId: string
) {
  const { decision } = await resolveCheckoutPriceForUser(
    userId,
    requestedPriceId
  );
  return decision.expectation;
}
