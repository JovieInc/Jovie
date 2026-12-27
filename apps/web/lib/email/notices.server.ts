import 'server-only';
import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  gte,
  inArray,
  lte,
} from 'drizzle-orm';
import type Stripe from 'stripe';
import { BASE_URL, getProfileUrl } from '@/constants/domains';
import { isInternalAccount } from '@/lib/accounts/internal-account';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import { db } from '@/lib/db';
import { operatingRows } from '@/lib/db/ovie-operating-rows';
import { users } from '@/lib/db/schema/auth';
import { billingAuditLog, stripeWebhookEvents } from '@/lib/db/schema/billing';
import { discogReleases } from '@/lib/db/schema/content';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureCriticalError } from '@/lib/error-tracking';
import { isEmailSuppressed } from '@/lib/notifications/suppression';
import { stripe } from '@/lib/stripe/client';
import { formatAmount } from '@/lib/utils/format-number';
import { type StreamSendResult, sendStreamEmail } from './gateway';
import { NOTICE_START, noticeEnabled } from './notice-policy';
import registry from './stream-registry.json';
import { type Notice, renderNotice } from './templates/billing-identity';

type Recipient =
  | { userId: string }
  | { customerId: string }
  | { subscriptionId: string };

// A later payment cannot make an older event eligible on replay.
async function paidSinceLaunch(userId: string, at: Date) {
  const [payment] = await db
    .select({ id: billingAuditLog.id })
    .from(billingAuditLog)
    .innerJoin(
      stripeWebhookEvents,
      eq(stripeWebhookEvents.stripeEventId, billingAuditLog.stripeEventId)
    )
    .where(
      and(
        eq(billingAuditLog.userId, userId),
        eq(stripeWebhookEvents.type, 'invoice.payment_succeeded'),
        gte(stripeWebhookEvents.stripeCreatedAt, new Date(NOTICE_START)),
        lte(stripeWebhookEvents.stripeCreatedAt, at),
        drizzleSql`${stripeWebhookEvents.payload}->>'livemode' = 'true'`,
        drizzleSql`(${stripeWebhookEvents.payload} #>> '{data,object,amount_paid}')::bigint > 0`
      )
    )
    .limit(1);
  return Boolean(payment);
}

async function recipientFor(recipient: Recipient, at: Date) {
  const [person] = await db
    .select({
      id: users.id,
      email: users.email,
      signup: users.createdAt,
      name: users.name,
      accountClass: users.accountClass,
      deleted: users.deletedAt,
      suppressed: users.outboundSuppressedAt,
      profile: users.activeProfileId,
    })
    .from(users)
    .where(
      'userId' in recipient
        ? eq(users.id, recipient.userId)
        : 'customerId' in recipient
          ? eq(users.stripeCustomerId, recipient.customerId)
          : eq(users.stripeSubscriptionId, recipient.subscriptionId)
    )
    .limit(1);
  if (
    !person?.email ||
    person.deleted ||
    person.suppressed ||
    isInternalAccount(person) ||
    person.signup > at ||
    (await isEmailSuppressed(person.email)).suppressed
  )
    return;
  const eligible =
    person.signup.getTime() >= NOTICE_START ||
    (at.getTime() >= NOTICE_START && (await paidSinceLaunch(person.id, at)));
  return { ...person, email: person.email, eligible };
}

type Person = NonNullable<Awaited<ReturnType<typeof recipientFor>>>;

// Pin the route per invoice so a payment, a hold or a replay between attempts
// cannot move a customer from one series of emails to the other.
export async function routePaymentFailure(
  userId: string,
  invoice: Stripe.Invoice,
  at: Date,
  legacy: () => Promise<void>
) {
  if (!invoice.livemode) return;
  const person = await recipientFor({ userId }, at);
  if (!person) return;
  const enabled = noticeEnabled('failed', at);
  const proposed = enabled && person.eligible ? 'failed' : 'legacy';
  const key = 'failure-route:' + person.id + ':' + invoice.id;
  const route = (await operatingRows.setIfAbsent(key, proposed))
    ? proposed
    : await operatingRows.get(key);
  if (route === 'legacy') return legacy();
  if (
    route !== 'failed' ||
    !enabled ||
    invoice.billing_reason !== 'subscription_cycle' ||
    invoice.attempt_count !== 1 ||
    invoice.amount_due <= 0
  )
    return;
  await sendToAccount(person, invoice.id, at, {
    purpose: 'failed',
    amount: formatAmount(invoice.amount_due, invoice.currency),
  });
}

export async function deliverNotice(
  recipient: Recipient,
  event: string,
  at: Date,
  notice: Notice,
  refundId?: string
) {
  const { purpose } = notice;
  if (!noticeEnabled(purpose, at)) return;
  const person = await recipientFor(recipient, at);
  if (!person?.eligible) return;
  return sendToAccount(person, event, at, notice, refundId);
}

async function sendToAccount(
  person: Person,
  event: string,
  at: Date,
  notice: Notice,
  refundId?: string
) {
  const { purpose } = notice;
  if (purpose === 'failed') {
    const [page] = await db
      .select({ public: creatorProfiles.isPublic })
      .from(creatorProfiles)
      .where(
        and(
          eq(creatorProfiles.userId, person.id),
          person.profile ? eq(creatorProfiles.id, person.profile) : undefined,
          eq(creatorProfiles.isPublic, true)
        )
      )
      .limit(1);
    notice = { ...notice, publicPage: page?.public === true };
  }
  const key = `transactional:${person.id}:${purpose}:${event}`;
  const value = { at: at.toISOString() };
  if (!(await operatingRows.setIfAbsent(key, value))) return;
  const claims = [key];
  let result: StreamSendResult | undefined;
  try {
    if (refundId) {
      const line = `refund-line:${person.id}:${refundId}`;
      if (await operatingRows.setIfAbsent(line, value)) claims.push(line);
      else if (notice.purpose === 'subscription_refund') return;
      else if (notice.purpose === 'turned-down')
        notice = { ...notice, refunded: undefined };
    }
    const first = person.name?.trim().split(/\s+/)[0];
    result = await sendStreamEmail({
      ...renderNotice(notice, first?.includes('@') ? null : first),
      to: person.email,
      stream: 'transactional',
      purpose,
      consent: { basis: 'account-transaction' },
      replyTo: registry.streams.transactional.replyTo,
      idempotencyKey: key,
    });
    if (result.status === 'sent') return { success: true };
  } catch {
    // Transport exceptions may include recipient data. Report only safe identifiers.
  }
  const status = result?.status;
  try {
    if (status === 'skipped' || status === 'rejected') {
      await db
        .delete(ovieOperatingKv)
        .where(inArray(ovieOperatingKv.key, claims));
    }
  } finally {
    await captureCriticalError(
      'Transactional notice delivery failed',
      new Error('Notice delivery failed'),
      { purpose, eventId: event, outcome: status ?? 'unknown' }
    );
  }
  return { success: false };
}

export async function claimPageNotice(
  profileId: string,
  expectedUserId: string | undefined,
  at: Date,
  detail:
    | { purpose: 'public' | 'public-unchecked' }
    | { purpose: 'more'; code: string }
) {
  const [page] = await db
    .select({
      userId: creatorProfiles.userId,
      settings: creatorProfiles.settings,
      claimed: creatorProfiles.isClaimed,
      handle: creatorProfiles.usernameNormalized,
      public: creatorProfiles.isPublic,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  if (!page?.userId || (expectedUserId && page.userId !== expectedUserId))
    return;
  const { userId } = page;
  const { purpose } = detail;
  const proof = readClaimVerification(page.settings);
  if (purpose === 'public-unchecked' && (!page.claimed || proof)) return;
  if (
    detail.purpose === 'more' &&
    (proof?.status !== 'pending_verification' ||
      proof.proofCode !== detail.code)
  )
    return;
  const event = `${profileId}:${at.getTime()}`;
  if (detail.purpose === 'more')
    return deliverNotice({ userId }, event, at, {
      purpose: 'more',
      code: detail.code,
      url: BASE_URL + '/claim/status',
    });
  if (!page.public) return;
  const [release] = await db
    .select({ cover: discogReleases.artworkUrl })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, profileId),
        lte(discogReleases.releaseDate, at)
      )
    )
    .orderBy(desc(discogReleases.releaseDate))
    .limit(1);
  return deliverNotice(
    { userId },
    purpose === 'public-unchecked' ? profileId : event,
    at,
    {
      purpose: detail.purpose,
      url: getProfileUrl(page.handle),
      cover: release?.cover,
    }
  );
}

export async function endedNotice(
  userId: string,
  subscription: Stripe.Subscription,
  at: Date
) {
  const latest = subscription.latest_invoice;
  const invoice =
    typeof latest === 'string'
      ? await stripe.invoices.retrieve(latest)
      : latest;
  const amount = invoice?.amount_due
    ? formatAmount(invoice.amount_due, invoice.currency)
    : undefined;
  return deliverNotice({ userId }, subscription.id, at, {
    purpose: 'ended',
    amount,
  });
}

export async function refundNotice(
  charge: Stripe.Charge,
  invoice: Stripe.Invoice,
  ended: boolean,
  at: Date
) {
  const customerId =
    typeof charge.customer === 'string' ? charge.customer : charge.customer?.id;
  if (
    !customerId ||
    !charge.livemode ||
    !charge.refunded ||
    !charge.amount_refunded
  )
    return;
  const refunds = await stripe.refunds.list({ charge: charge.id, limit: 100 });
  const succeeded = refunds.data.filter(r => r.status === 'succeeded');
  if (succeeded.reduce((sum, r) => sum + r.amount, 0) !== charge.amount) return;
  const refund = succeeded[0];
  // The rejection creates the refund before it commits its decision. Stripe can arrive first.
  if (
    refund.metadata?.source === 'claim_verification_rejected' &&
    noticeEnabled('turned-down', new Date(refund.created * 1000))
  )
    return;
  const card = charge.payment_method_details?.card;
  return deliverNotice(
    { customerId },
    charge.id,
    at,
    {
      purpose: 'subscription_refund',
      amount: formatAmount(charge.amount_refunded, charge.currency),
      date: new Date(refund.created * 1000),
      charged: new Date(charge.created * 1000),
      card:
        card?.brand && card.last4
          ? `${card.brand[0].toUpperCase() + card.brand.slice(1)} ending ${card.last4}`
          : undefined,
      receipt: invoice.number,
      ended,
    },
    refund.id
  );
}

export async function rejectedNotice(
  userId: string,
  event: string,
  at: Date,
  artist: string | null,
  refundId: string | null
) {
  const refund = refundId
    ? await stripe.refunds.retrieve(refundId, { expand: ['charge'] })
    : null;
  const paid =
    refund?.charge &&
    typeof refund.charge !== 'string' &&
    refund.charge.livemode &&
    refund.status === 'succeeded' &&
    refund.amount > 0
      ? refund
      : null;
  return deliverNotice(
    { userId },
    event,
    at,
    {
      purpose: 'turned-down',
      artist,
      refunded: paid ? formatAmount(paid.amount, paid.currency) : undefined,
    },
    paid?.id
  );
}
