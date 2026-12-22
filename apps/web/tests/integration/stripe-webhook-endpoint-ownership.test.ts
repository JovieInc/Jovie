// @vitest-environment node
// Stripe sends one event to every endpoint subscribed to its type. These cases
// deliver the same signed event to each endpoint in both orders, through the
// real routes, persistence and replay (JOV-17826). Only Stripe network calls and
// notification/cache sinks are stubbed. Target database: see
// stripe-webhook-reconciliation.test.ts.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import type postgres from 'postgres';
import Stripe from 'stripe';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const SECRETS = {
  billing: 'whsec_ownership_billing',
  merch: 'whsec_ownership_merch',
  tips: 'whsec_ownership_tips',
} as const;

const { retrieveSubscription } = vi.hoisted(() => {
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_ownership_billing';
  process.env.STRIPE_WEBHOOK_SECRET_MERCH = 'whsec_ownership_merch';
  process.env.STRIPE_WEBHOOK_SECRET_TIPS = 'whsec_ownership_tips';
  const loopback = process.env.STRIPE_RECONCILIATION_TEST_DATABASE_URL?.trim();
  if (loopback) process.env.DATABASE_URL = loopback;
  return { retrieveSubscription: vi.fn() };
});

vi.mock('@/lib/stripe/client', async importOriginal => {
  const { default: StripeSdk } = await import('stripe');
  return {
    ...(await importOriginal<typeof import('@/lib/stripe/client')>()),
    stripe: {
      webhooks: StripeSdk.webhooks,
      subscriptions: {
        retrieve: retrieveSubscription,
        list: async () => ({ data: [] }),
      },
      paymentIntents: {
        retrieve: async (id: string) => ({ id, object: 'payment_intent' }),
      },
      invoicePayments: { list: async () => ({ data: [] }) },
    },
  };
});
vi.mock('@/lib/error-tracking', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/error-tracking')>()),
  captureCriticalError: vi.fn(),
}));
vi.mock('@/lib/notifications/providers/slack', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sendSlackMessage: vi.fn(async () => ({ status: 'sent' })),
  notifySlackUpgrade: vi.fn(async () => undefined),
  notifySlackCancellation: vi.fn(async () => undefined),
}));
// Next's cache invalidation needs a request context this test does not have.
vi.mock('next/cache', async importOriginal => ({
  ...(await importOriginal<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock('@/lib/email/paid-welcome', () => ({
  enqueuePaidWelcomeAfterEntitlement: vi.fn(),
}));

import { replayUnprocessedStripeWebhooks } from '@/lib/billing/webhook-replay';
import { db } from '@/lib/db';
import { tips } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { merchCards, merchOrders } from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { PRICE_MAPPINGS } from '@/lib/stripe/config';
import {
  openStripeLedgerDatabase,
  resolveStripeLedgerTarget,
} from './fixtures/stripe-ledger-database';

type Endpoint = keyof typeof SECRETS;
type StripeEvent = ReturnType<typeof stripeEvent>;

const target = resolveStripeLedgerTarget(process.env);
const PARKED_LEASE = new Date('9999-01-01T00:00:00.000Z');
const suffix = randomUUID().slice(0, 8);
const priceId = `price_owner_${suffix}`;
const eventIds: string[] = [];

function stripeEvent(
  type: string,
  object: Record<string, unknown>,
  created = Math.floor(Date.now() / 1000)
) {
  const id = `evt_owner_${randomUUID().slice(0, 12)}`;
  eventIds.push(id);
  return {
    id,
    object: 'event',
    type,
    created,
    livemode: true,
    data: { object },
  };
}

async function deliver(event: StripeEvent, endpoint: Endpoint) {
  const { POST } = await {
    billing: () => import('@/app/api/stripe/webhooks/route'),
    merch: () => import('@/app/api/webhooks/stripe-merch/route'),
    tips: () => import('@/app/api/webhooks/stripe-tips/route'),
  }[endpoint]();
  const payload = JSON.stringify(event);
  const response = await POST(
    new NextRequest(`https://jov.ie/webhook/${endpoint}`, {
      method: 'POST',
      body: payload,
      headers: {
        'stripe-signature': Stripe.webhooks.generateTestHeaderString({
          payload,
          secret: SECRETS[endpoint],
        }),
      },
    })
  );
  return response.status;
}

/** Replay selects rows stored over two hours before the time it is given. */
const replayStoredEvents = (hoursFromNow = 3) =>
  replayUnprocessedStripeWebhooks(
    new Date(Date.now() + hoursFromNow * 60 * 60_000)
  );

describe.skipIf(!target)(
  'Each Stripe endpoint handles its own events (real Postgres)',
  () => {
    let client: postgres.Sql;
    let close: () => Promise<void>;
    let parked: { id: string; processing_started_at: Date | null }[] = [];
    const userIds: string[] = [];
    const cardIds: string[] = [];

    beforeAll(async () => {
      if (!target) throw new Error('Database target missing');
      ({ client, close } = await openStripeLedgerDatabase(target));
      parked = await client`SELECT id, processing_started_at
        FROM stripe_webhook_events WHERE processed_at IS NULL`;
      if (parked.length > 0) {
        await client`UPDATE stripe_webhook_events
          SET processing_started_at = ${PARKED_LEASE}
          WHERE id IN ${client(parked.map(row => row.id))}`;
      }
      PRICE_MAPPINGS[priceId] = {
        priceId,
        plan: 'pro',
        amount: 1200,
        currency: 'usd',
        interval: 'month',
        description: 'Endpoint ownership price',
      };
    });

    beforeEach(() => {
      retrieveSubscription.mockReset();
    });

    afterAll(async () => {
      delete PRICE_MAPPINGS[priceId];
      if (!client) return;
      for (const row of parked) {
        await client`UPDATE stripe_webhook_events
          SET processing_started_at = ${row.processing_started_at}
          WHERE id = ${row.id} AND processing_started_at = ${PARKED_LEASE}`;
      }
      if (eventIds.length > 0) {
        await client`DELETE FROM stripe_webhook_events
          WHERE payload ->> 'id' IN ${client(eventIds)}`;
      }
      if (cardIds.length > 0) {
        await client`DELETE FROM merch_orders WHERE merch_card_id IN ${client(cardIds)}`;
        await client`DELETE FROM merch_cards WHERE id IN ${client(cardIds)}`;
      }
      if (userIds.length > 0) {
        await client`DELETE FROM billing_audit_log WHERE user_id IN ${client(userIds)}`;
        await client`DELETE FROM users WHERE id IN ${client(userIds)}`;
      }
      await close();
    });

    async function seedUser() {
      const name = `owner${randomUUID().slice(0, 12).replaceAll('-', '')}`;
      const [user] = await db
        .insert(users)
        .values({
          clerkId: `user_${name}`,
          email: `${name}@example.test`,
          userStatus: 'active',
        })
        .returning({ id: users.id });
      userIds.push(user.id);
      return { id: user.id, name, clerkId: `user_${name}` };
    }

    async function seedSubscriber() {
      const user = await seedUser();
      const subscription = {
        id: `sub_${user.name}`,
        object: 'subscription',
        status: 'active',
        customer: `cus_${user.name}`,
        created: Math.floor(Date.now() / 1000),
        latest_invoice: `in_${user.name}`,
        metadata: { clerk_user_id: user.clerkId },
        items: {
          object: 'list',
          data: [{ id: 'si_owner', price: { id: priceId, object: 'price' } }],
        },
      };
      retrieveSubscription.mockResolvedValue(subscription);
      const checkout = stripeEvent('checkout.session.completed', {
        id: `cs_${user.name}`,
        object: 'checkout.session',
        mode: 'subscription',
        payment_status: 'paid',
        amount_total: 1200,
        customer: subscription.customer,
        subscription: subscription.id,
        metadata: { clerk_user_id: user.clerkId },
      });
      const isPro = async () => {
        const [row] = await db
          .select({ isPro: users.isPro })
          .from(users)
          .where(eq(users.id, user.id));
        return row.isPro;
      };
      const auditRows = async (event: StripeEvent) =>
        (
          await client`SELECT id FROM billing_audit_log
            WHERE stripe_event_id = ${event.id} AND user_id = ${user.id}`
        ).length;
      return { subscription, checkout, isPro, auditRows };
    }

    async function seedProfile() {
      const user = await seedUser();
      const [profile] = await db
        .insert(creatorProfiles)
        .values({
          userId: user.id,
          creatorType: 'artist',
          username: user.name,
          usernameNormalized: user.name,
          displayName: 'Endpoint Ownership',
        })
        .returning({ id: creatorProfiles.id });
      const tipRows = () =>
        db.select().from(tips).where(eq(tips.creatorProfileId, profile.id));
      return { user, profile, tipRows };
    }

    async function seedMerchOrder() {
      const { user, profile, tipRows } = await seedProfile();
      const cents = {
        retailPriceCents: 3500,
        estimatedPrintfulProductCostCents: 1200,
      };
      const [card] = await db
        .insert(merchCards)
        .values({
          ...cents,
          creatorProfileId: profile.id,
          createdByClerkUserId: user.clerkId,
          status: 'live',
          title: 'Tour tee',
          description: 'Tour tee',
          productType: 'tee',
          primaryImageUrl: 'https://example.test/tee.png',
          printful: {
            catalogProductId: 1,
            catalogVariantIds: [1],
            variantMap: {},
            placements: ['front'],
            techniques: ['dtg'],
            printFileUrls: ['https://example.test/tee-print.png'],
            availabilityRegion: 'US',
            shippingProfile: 'standard',
          },
          pricing: {
            ...cents,
            currency: 'USD',
            estimatedShippingCostCents: 0,
            stripeFeeEstimateCents: 0,
            refundReserveCents: 0,
            artistRoyaltyRateBps: 5000,
            artistPayoutPerUnitEstimateCents: 0,
            jovieMarginPerUnitEstimateCents: 0,
          },
          learning: {
            styleLane: 'minimal',
            typographyStyle: 'sans',
            graphicDensity: 'minimal',
            garmentColor: 'black',
            motifs: [],
            selectedOverOptionIds: [],
            rejectedAttributes: [],
          },
        })
        .returning({ id: merchCards.id });
      cardIds.push(card.id);
      const [order] = await db
        .insert(merchOrders)
        .values({
          creatorProfileId: profile.id,
          merchCardId: card.id,
          selectedVariantId: 1,
          selectedVariantKey: 'black-m',
          subtotalCents: 3500,
          totalCents: 3500,
        })
        .returning({ id: merchOrders.id });
      const paymentIntent = `pi_${user.name}`;
      const metadata = {
        source: 'merch_checkout',
        merch_order_id: order.id,
        profile_id: profile.id,
      };
      return {
        tipRows,
        checkout: stripeEvent('checkout.session.completed', {
          id: `cs_${user.name}`,
          object: 'checkout.session',
          mode: 'payment',
          payment_status: 'paid',
          amount_total: 3500,
          customer: null,
          payment_intent: paymentIntent,
          metadata,
        }),
        refund: stripeEvent('charge.refunded', {
          id: `ch_${user.name}`,
          object: 'charge',
          payment_intent: paymentIntent,
          amount: 3500,
          amount_refunded: 3500,
          refunded: true,
          metadata,
        }),
        order: async () => {
          const [row] = await db
            .select()
            .from(merchOrders)
            .where(eq(merchOrders.id, order.id));
          return row;
        },
      };
    }

    const orders: Endpoint[][] = [
      ['merch', 'billing'],
      ['billing', 'merch'],
      ['tips', 'billing'],
      ['billing', 'tips'],
    ];
    const billingAndMerch = orders.slice(0, 2);

    it.each(orders)(
      'grants Pro once when a subscription checkout reaches %s, then %s',
      async (...endpoints) => {
        const { checkout, isPro, auditRows } = await seedSubscriber();
        for (const endpoint of [...endpoints, ...endpoints]) {
          expect(await deliver(checkout, endpoint)).toBe(200);
        }
        expect(await isPro()).toBe(true);
        expect(await auditRows(checkout)).toBe(1);
      }
    );

    it.each(billingAndMerch)(
      'revokes Pro when a subscription refund reaches %s, then %s',
      async (...endpoints) => {
        const { subscription, checkout, isPro } = await seedSubscriber();
        expect(await deliver(checkout, 'billing')).toBe(200);
        expect(await isPro()).toBe(true);

        retrieveSubscription.mockResolvedValue({
          ...subscription,
          status: 'canceled',
        });
        const refund = stripeEvent(
          'charge.refunded',
          {
            id: `ch_${subscription.id}`,
            object: 'charge',
            customer: subscription.customer,
            payment_intent: `pi_${subscription.id}`,
            invoice: {
              id: subscription.latest_invoice,
              object: 'invoice',
              subscription: subscription.id,
            },
            amount: 1200,
            amount_refunded: 1200,
            refunded: true,
            metadata: {},
          },
          checkout.created + 60
        );
        for (const endpoint of [...endpoints, ...endpoints]) {
          expect(await deliver(refund, endpoint)).toBe(200);
        }
        expect(await isPro()).toBe(false);
      }
    );

    it.each(billingAndMerch)(
      'pays and refunds a merch order when each event reaches %s, then %s',
      async (...endpoints) => {
        const { checkout, refund, order } = await seedMerchOrder();
        for (const endpoint of [...endpoints, ...endpoints]) {
          expect(await deliver(checkout, endpoint)).toBe(200);
        }
        expect((await order()).paidAt).not.toBeNull();
        for (const endpoint of [...endpoints, ...endpoints]) {
          expect(await deliver(refund, endpoint)).toBe(200);
        }
        expect((await order()).status).toBe('refunded');
      }
    );

    it('refunds a paid merch order when the refund reaches billing first', async () => {
      const { checkout, refund, order } = await seedMerchOrder();
      expect(await deliver(checkout, 'merch')).toBe(200);
      expect((await order()).paidAt).not.toBeNull();
      await deliver(refund, 'billing');
      expect(await deliver(refund, 'merch')).toBe(200);
      expect((await order()).status).toBe('refunded');
    });

    it.each([
      ['tips', 'merch'],
      ['merch', 'tips'],
    ] as Endpoint[][])(
      'records a merch sale as an order and never a tip when it reaches %s, then %s',
      async (...endpoints) => {
        const { checkout, refund, order, tipRows } = await seedMerchOrder();
        for (const endpoint of endpoints) {
          expect(await deliver(checkout, endpoint)).toBe(200);
        }
        expect((await order()).paidAt).not.toBeNull();
        expect(await tipRows()).toEqual([]);
        for (const endpoint of endpoints) {
          expect(await deliver(refund, endpoint)).toBe(200);
        }
        expect((await order()).status).toBe('refunded');
        expect(await tipRows()).toEqual([]);
      }
    );

    it.each([
      ['billing', 'tips'],
      ['tips', 'billing'],
      ['merch', 'tips'],
      ['tips', 'merch'],
    ] as Endpoint[][])(
      'records and refunds a tip once when it reaches %s, then %s',
      async (...endpoints) => {
        const { user, profile, tipRows } = await seedProfile();
        const metadata = { source: 'tip_checkout', profile_id: profile.id };
        const paymentIntent = `pi_${user.name}`;
        const checkout = stripeEvent('checkout.session.completed', {
          id: `cs_${user.name}`,
          object: 'checkout.session',
          mode: 'payment',
          payment_status: 'paid',
          amount_total: 500,
          customer: null,
          payment_intent: paymentIntent,
          metadata,
        });
        const refund = stripeEvent('charge.refunded', {
          id: `ch_${user.name}`,
          object: 'charge',
          payment_intent: paymentIntent,
          amount: 500,
          amount_refunded: 500,
          refunded: true,
          metadata,
        });
        const statusesAfter = async (event: StripeEvent) => {
          for (const endpoint of endpoints) {
            const status = await deliver(event, endpoint);
            if (endpoint === 'tips') expect(status).toBe(200);
          }
          return (await tipRows()).map(tip => tip.status);
        };
        expect(await statusesAfter(checkout)).toEqual(['completed']);
        expect(await statusesAfter(refund)).toEqual(['refunded']);
      }
    );

    it('still grants Pro when billing fails after merch finished', async () => {
      const { subscription, checkout, isPro, auditRows } =
        await seedSubscriber();
      retrieveSubscription.mockRejectedValue(new Error('Stripe is down'));
      expect(await deliver(checkout, 'merch')).toBe(200);
      expect(await deliver(checkout, 'billing')).toBe(500);
      expect(await isPro()).toBe(false);

      retrieveSubscription.mockResolvedValue(subscription);
      await replayStoredEvents();
      expect(await isPro()).toBe(true);
      expect(await deliver(checkout, 'billing')).toBe(200);
      expect(await auditRows(checkout)).toBe(1);
    });

    it('applies merch events that only ever reach billing, through replay', async () => {
      const { checkout, refund, order } = await seedMerchOrder();
      expect(await deliver(checkout, 'billing')).toBe(200);
      await replayStoredEvents();
      expect((await order()).paidAt).not.toBeNull();
      expect(await deliver(refund, 'billing')).toBe(200);
      await replayStoredEvents();
      expect((await order()).status).toBe('refunded');
    });

    describe('rows written before each endpoint had its own', () => {
      const storeOldRow = (event: StripeEvent, processed: boolean) =>
        client`INSERT INTO stripe_webhook_events
          (stripe_event_id, type, payload, stripe_created_at, processed_at)
          VALUES (${event.id}, ${event.type}, ${client.json(event as never)},
            ${new Date(event.created * 1000)}, ${processed ? new Date() : null})`;

      it('lets billing handle a checkout an older build closed for merch', async () => {
        const { checkout, isPro, auditRows } = await seedSubscriber();
        await storeOldRow(checkout, true);
        expect(await deliver(checkout, 'billing')).toBe(200);
        expect(await isPro()).toBe(true);
        expect(await deliver(checkout, 'billing')).toBe(200);
        expect(await auditRows(checkout)).toBe(1);
      });

      it('lets merch handle a refund an older build closed for billing', async () => {
        const { checkout, refund, order } = await seedMerchOrder();
        expect(await deliver(checkout, 'merch')).toBe(200);
        await storeOldRow(refund, true);
        expect(await deliver(refund, 'merch')).toBe(200);
        expect((await order()).status).toBe('refunded');
      });

      /** Turn this event's rows into the single row an older build kept. */
      const mergeIntoOldRow = async (event: StripeEvent) => {
        await client`DELETE FROM stripe_webhook_events
          WHERE payload ->> 'id' = ${event.id}`;
        await storeOldRow(event, true);
      };

      it('changes nothing when a handled event is delivered again', async () => {
        const { checkout, isPro, auditRows } = await seedSubscriber();
        expect(await deliver(checkout, 'billing')).toBe(200);
        await mergeIntoOldRow(checkout);
        expect(await deliver(checkout, 'billing')).toBe(200);
        expect(await isPro()).toBe(true);
        expect(await auditRows(checkout)).toBe(1);

        const merch = await seedMerchOrder();
        expect(await deliver(merch.checkout, 'merch')).toBe(200);
        const paid = await merch.order();
        await mergeIntoOldRow(merch.checkout);
        expect(await deliver(merch.checkout, 'merch')).toBe(200);
        expect(await merch.order()).toEqual(paid);

        expect(await deliver(merch.refund, 'merch')).toBe(200);
        await mergeIntoOldRow(merch.checkout);
        await mergeIntoOldRow(merch.refund);
        expect(await deliver(merch.refund, 'merch')).toBe(200);
        expect(await deliver(merch.checkout, 'merch')).toBe(200);
        expect((await merch.order()).status).toBe('refunded');
      });

      it('replays an unfinished row through the endpoint its payload names', async () => {
        const merch = await seedMerchOrder();
        await storeOldRow(merch.checkout, false);
        const subscriber = await seedSubscriber();
        await storeOldRow(subscriber.checkout, false);
        await replayStoredEvents();
        expect((await merch.order()).paidAt).not.toBeNull();
        expect(await subscriber.isPro()).toBe(true);
      });
    });
  }
);
