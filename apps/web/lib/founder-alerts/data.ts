import 'server-only';
import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  gte,
  isNull,
  like,
  or,
} from 'drizzle-orm';
import { isInternalAccount } from '../accounts/internal-account';
import {
  isClaimVerificationOpen,
  readClaimVerification,
} from '../claim/claim-verification';
import { db } from '../db';
import { users } from '../db/schema/auth';
import { ovieOperatingKv as kv } from '../db/schema/ovie';
import {
  userProfileClaims as claims,
  creatorProfiles as profiles,
} from '../db/schema/profiles';
import type { Account, Entry, Step } from './contract';

async function linked(ref: Account) {
  if (!('charge' in ref)) return ref;
  const { stripe } = await import('../stripe/client');
  const charge = await stripe.charges.retrieve(ref.charge);
  if (!charge.livemode || !charge.customer) return null;
  return {
    customer:
      typeof charge.customer === 'string'
        ? charge.customer
        : charge.customer.id,
  };
}
export async function accountFor(account: Account) {
  const ref = await linked(account);
  if (!ref) return null;
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      accountClass: users.accountClass,
      createdAt: users.createdAt,
      paid: users.isPro,
      active: users.activeProfileId,
    })
    .from(users)
    .where(
      and(
        isNull(users.deletedAt),
        'id' in ref
          ? eq(users.id, ref.id)
          : eq(users.stripeCustomerId, ref.customer)
      )
    )
    .limit(1);
  if (!user) return null;
  const rows = await db
    .select({
      id: profiles.id,
      artist: profiles.displayName,
      spotify: profiles.spotifyId,
      followers: profiles.spotifyFollowers,
      settings: profiles.settings,
      claim: claims.id,
    })
    .from(profiles)
    .leftJoin(
      claims,
      and(eq(claims.creatorProfileId, profiles.id), eq(claims.userId, user.id))
    )
    .where(or(eq(profiles.userId, user.id), eq(claims.userId, user.id)));
  const profile =
    rows.find(r => r.id === user.active) ?? rows.find(r => r.claim) ?? rows[0];
  return {
    ...user,
    artist: profile?.artist,
    followers: profile?.spotify ? profile.followers : null,
    claimed: rows.some(
      r => r.claim || isClaimVerificationOpen(readClaimVerification(r.settings))
    ),
  };
}

/**
 * Deleting an account clears its email and unlinks its Stripe customer, so
 * accountFor finds nothing. The class on the closed row, or the email Stripe
 * still holds, tells a test account from a customer.
 */
export async function closedAccountIsInternal(account: Account) {
  const ref = await linked(account);
  if (!ref) return false;
  if ('id' in ref) {
    const [row] = await db
      .select({ email: users.email, accountClass: users.accountClass })
      .from(users)
      .where(eq(users.id, ref.id))
      .limit(1);
    return Boolean(row && isInternalAccount(row));
  }
  const { stripe } = await import('../stripe/client');
  const customer = await stripe.customers.retrieve(ref.customer);
  return !customer.deleted && isInternalAccount({ email: customer.email });
}

/** Where backup alerts go: the account email of the one configured founder. */
export async function founderEmail(id: string) {
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .limit(1);
  return user?.email ?? null;
}

export async function pending(held: boolean) {
  const rows = await db
    .select({ value: kv.value })
    .from(kv)
    .where(
      and(
        like(kv.key, 'founder-alert:%'),
        drizzleSql`${kv.value}->>'state'='queued'`,
        held
          ? drizzleSql`${kv.value}->>'night' is not null`
          : drizzleSql`${kv.value}->>'night' is null and (${kv.value}->>'next')::bigint <= ${Date.now()}`
      )
    )
    .orderBy(asc(drizzleSql`${kv.value}->>'occurredAt'`), asc(kv.key))
    .limit(held ? 1000 : 20);
  return rows.map(row => row.value as Entry);
}

// Only production signups from this release have a ledger entry. The funnel
// event deliberately doesn't identify a user, so join the checkout marker.
export async function stuckCandidates() {
  const rows = await db
    .select({ value: kv.value })
    .from(kv)
    .where(
      and(
        or(like(kv.key, 'founder-alert:%'), like(kv.key, 'founder-checkout:%')),
        gte(kv.updatedAt, new Date(Date.now() - 86400000)),
        drizzleSql`${kv.value}->>'kind' in ('signup','checkout','paid','stuck')`
      )
    );
  const events = rows.map(
    r =>
      r.value as {
        kind: string;
        account: { id: string };
        occurredAt: string;
        facts?: { step?: Step };
        state?: string;
      }
  );
  const paid = new Set(
    events.filter(e => e.kind === 'paid').map(e => e.account.id)
  );
  const seen = new Set(
    events
      .filter(e => e.kind === 'stuck')
      .map(e => e.account.id + ':' + e.facts?.step)
  );
  const signups = new Set(
    events
      .filter(e => e.kind === 'signup' && e.state !== 'suppressed')
      .map(e => e.account.id)
  );
  return events
    .flatMap(e => {
      if (e.kind !== 'checkout' && e.kind !== 'signup') return [];
      const at = Date.parse(e.occurredAt);
      const step: Step = e.kind === 'signup' ? 'claim' : 'checkout';
      if (
        seen.has(e.account.id + ':' + step) ||
        (step === 'checkout' && paid.has(e.account.id))
      )
        return [];
      return signups.has(e.account.id) &&
        Date.now() - at >= 45 * 60000 &&
        Date.now() - at <= 86400000
        ? [{ id: e.account.id, step, at }]
        : [];
    })
    .slice(0, 20);
}
