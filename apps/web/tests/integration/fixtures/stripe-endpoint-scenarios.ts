// Rows and signed-event payloads for the Stripe endpoint ownership suite.
// The id lists record what was created so the suite can delete it.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { tips } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { merchCards, merchOrders } from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';

export const eventIds: string[] = [];
export const userIds: string[] = [];
export const cardIds: string[] = [];

export type StripeEvent = ReturnType<typeof stripeEvent>;

export function stripeEvent(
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

export async function seedUser() {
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

export async function seedProfile() {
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

export async function seedMerchOrder() {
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
