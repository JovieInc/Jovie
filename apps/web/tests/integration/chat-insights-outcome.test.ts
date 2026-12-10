import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProfileForExistingUser } from '@/app/onboarding/actions/profile-setup';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { aiInsights } from '@/lib/db/schema/insights';
import {
  merchCards,
  merchOrders,
  merchPayoutLedgerEntries,
} from '@/lib/db/schema/merch';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { buildMerchPricingSnapshot } from '@/lib/merch/pricing';
import { showArtistPayouts, showMerchSales } from '@/lib/merch/service';
import { getInsightsSummary } from '@/lib/services/insights/lifecycle';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for chat insights tools (JOV-14474).
 */

vi.mock('server-only', () => ({}));

setupDatabaseBeforeAll();

const createdUserIds: string[] = [];
const createdProfileIds: string[] = [];
const createdMerchCardIds: string[] = [];
const createdOrderIds: string[] = [];

afterEach(async () => {
  if (createdOrderIds.length > 0) {
    await db
      .delete(merchPayoutLedgerEntries)
      .where(inArray(merchPayoutLedgerEntries.merchOrderId, createdOrderIds));
    await db
      .delete(merchOrders)
      .where(inArray(merchOrders.id, createdOrderIds));
  }
  if (createdMerchCardIds.length > 0) {
    await db
      .delete(merchCards)
      .where(inArray(merchCards.id, createdMerchCardIds));
  }
  if (createdProfileIds.length > 0) {
    await db
      .delete(aiInsights)
      .where(inArray(aiInsights.creatorProfileId, createdProfileIds));
  }
  if (createdUserIds.length > 0) {
    await db
      .update(users)
      .set({ activeProfileId: null })
      .where(inArray(users.id, createdUserIds));
  }
  if (createdProfileIds.length > 0) {
    await db
      .delete(userProfileClaims)
      .where(inArray(userProfileClaims.creatorProfileId, createdProfileIds));
    await db
      .delete(creatorProfiles)
      .where(inArray(creatorProfiles.id, createdProfileIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  createdOrderIds.length = 0;
  createdMerchCardIds.length = 0;
  createdProfileIds.length = 0;
  createdUserIds.length = 0;
});

async function createArtist(): Promise<{ profileId: string; clerkId: string }> {
  const suffix = randomUUID().slice(0, 12);
  const clerkId = `integration_insights_${suffix}`;
  const [user] = await db
    .insert(users)
    .values({
      clerkId,
      email: `insights-${suffix}@example.com`,
      userStatus: 'active',
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  const result = await db.transaction(tx =>
    createProfileForExistingUser(
      tx,
      user.id,
      `insights-${suffix}`,
      'Insights Outcome Artist'
    )
  );
  expect(result.status).toBe('created');
  const profileId = result.profileId as string;
  createdProfileIds.push(profileId);
  return { profileId, clerkId };
}

function merchCardValues(
  profileId: string,
  clerkId: string,
  overrides: Record<string, unknown>
) {
  const pricing = buildMerchPricingSnapshot({ printfulCostSource: 'printful' });
  return {
    creatorProfileId: profileId,
    createdByClerkUserId: clerkId,
    title: 'Outcome Tee',
    description: 'Integration outcome tee',
    productType: 'tshirt',
    primaryImageUrl: 'https://cdn.test/mockup.png',
    printful: {
      catalogProductId: 71,
      catalogVariantIds: [4011],
      variantMap: { M_black: 4011 },
      placements: ['front'],
      techniques: ['dtg'],
      printFileUrls: ['https://cdn.test/print.png'],
      availabilityRegion: 'US',
      shippingProfile: 'default',
      catalogCostSource: 'printful',
      catalogCostUpdatedAt: new Date().toISOString(),
    },
    retailPriceCents: 4500,
    estimatedPrintfulProductCostCents: 1750,
    estimatedShippingCostCents: 400,
    pricing,
    learning: {
      styleLane: 'test',
      typographyStyle: 'block',
      graphicDensity: 'medium' as const,
      garmentColor: 'black',
      motifs: [],
      selectedOverOptionIds: [],
      rejectedAttributes: [],
    },
    ...overrides,
  };
}

describe('chat insights tools (outcome)', () => {
  it('showTopInsights counts only active, unexpired insights for this artist', async () => {
    const artist = await createArtist();
    const bystander = await createArtist();
    const now = new Date();
    const later = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const past = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    await db.insert(aiInsights).values([
      {
        creatorProfileId: artist.profileId,
        insightType: 'city_growth',
        category: 'growth',
        priority: 'high',
        title: 'Austin is spiking',
        description: 'Fans in Austin grew week over week.',
        confidence: '0.91',
        periodStart: now,
        periodEnd: later,
        expiresAt: later,
        status: 'active',
      },
      {
        creatorProfileId: artist.profileId,
        insightType: 'release_momentum',
        category: 'content',
        priority: 'medium',
        title: 'Expired insight',
        description: 'Should not count.',
        confidence: '0.70',
        periodStart: past,
        periodEnd: now,
        expiresAt: past,
        status: 'active',
      },
      {
        creatorProfileId: bystander.profileId,
        insightType: 'tip_hotspot',
        category: 'revenue',
        priority: 'high',
        title: 'Bystander row',
        description: 'Not for artist.',
        confidence: '0.80',
        periodStart: now,
        periodEnd: later,
        expiresAt: later,
        status: 'active',
      },
    ]);

    const summary = await getInsightsSummary(artist.profileId);
    expect(summary.totalActive).toBe(1);
    expect(summary.insights).toHaveLength(1);
    expect(summary.insights[0]?.title).toBe('Austin is spiking');
  });

  it('showMerchSales aggregates gross revenue, purchases, and live cards', async () => {
    const artist = await createArtist();
    const bystander = await createArtist();

    const [live] = await db
      .insert(merchCards)
      .values(
        merchCardValues(artist.profileId, artist.clerkId, {
          status: 'live',
          purchases: 2,
          grossRevenueCents: 9000,
        })
      )
      .returning({ id: merchCards.id });
    createdMerchCardIds.push(live.id);

    await db.insert(merchCards).values(
      merchCardValues(artist.profileId, artist.clerkId, {
        status: 'paused',
        purchases: 10,
        grossRevenueCents: 50_000,
      })
    );

    await db.insert(merchCards).values(
      merchCardValues(bystander.profileId, bystander.clerkId, {
        status: 'live',
        purchases: 99,
        grossRevenueCents: 99_000,
      })
    );

    const summary = await showMerchSales(artist.profileId);
    expect(summary.grossRevenueCents).toBe(59_000);
    expect(summary.purchases).toBe(12);
    expect(summary.liveCards).toBe(1);
  });

  it('showArtistPayouts sums ledger buckets for the artist only', async () => {
    const artist = await createArtist();
    const bystander = await createArtist();

    const [card] = await db
      .insert(merchCards)
      .values(
        merchCardValues(artist.profileId, artist.clerkId, {
          status: 'live',
        })
      )
      .returning({ id: merchCards.id });
    createdMerchCardIds.push(card.id);

    async function insertLedger(
      profileId: string,
      cardId: string,
      clerkId: string,
      artistShareCents: number,
      payoutStatus:
        | 'accrued'
        | 'held_for_refund_window'
        | 'ready_to_pay'
        | 'paid_manually'
    ) {
      const orderId = randomUUID();
      await db.insert(merchOrders).values({
        id: orderId,
        creatorProfileId: profileId,
        merchCardId: cardId,
        status: 'paid',
        selectedVariantId: 4011,
        selectedVariantKey: 'M_black',
        subtotalCents: 4500,
        totalCents: 4500,
        stripeCheckoutSessionId: `cs_${orderId}`,
      });
      createdOrderIds.push(orderId);
      await db.insert(merchPayoutLedgerEntries).values({
        creatorProfileId: profileId,
        merchOrderId: orderId,
        merchCardId: cardId,
        grossSaleCents: 4500,
        artistShareCents,
        payoutStatus,
      });
    }

    await insertLedger(
      artist.profileId,
      card.id,
      artist.clerkId,
      500,
      'accrued'
    );
    await insertLedger(
      artist.profileId,
      card.id,
      artist.clerkId,
      300,
      'held_for_refund_window'
    );
    await insertLedger(
      artist.profileId,
      card.id,
      artist.clerkId,
      700,
      'ready_to_pay'
    );
    await insertLedger(
      artist.profileId,
      card.id,
      artist.clerkId,
      200,
      'paid_manually'
    );

    const [bystanderCard] = await db
      .insert(merchCards)
      .values(
        merchCardValues(bystander.profileId, bystander.clerkId, {
          status: 'live',
        })
      )
      .returning({ id: merchCards.id });
    await insertLedger(
      bystander.profileId,
      bystanderCard.id,
      bystander.clerkId,
      9999,
      'ready_to_pay'
    );

    const summary = await showArtistPayouts(artist.profileId);
    expect(summary.accruedCents).toBe(800);
    expect(summary.readyCents).toBe(700);
    expect(summary.paidCents).toBe(200);
  });
});
