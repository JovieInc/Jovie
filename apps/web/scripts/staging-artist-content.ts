import { and, eq, inArray, lte } from 'drizzle-orm';
import { hashRevision, ideaContent } from '@/lib/creator-documents/domain';
import type { DbOrTransaction } from '@/lib/db';
import {
  audienceActions,
  audienceMembers,
  notificationSubscriptions,
} from '@/lib/db/schema/analytics';
import {
  creatorDocumentRevisions,
  creatorDocuments,
} from '@/lib/db/schema/creator-documents';
import { merchCards } from '@/lib/db/schema/merch';
import { tourDates } from '@/lib/db/schema/tour';
import { workItemPlacements, workItems, works } from '@/lib/db/schema/works';
import {
  buildCrawlFixtureMerchSnapshots,
  CRAWL_FIXTURE_MERCH_IMAGE_PATH,
} from '@/lib/synthetic/crawl-content-fixture';

const marker = 'staging-test-artist-v1';
const day = 86_400_000;
// Reserved fixture UUIDs. Only the show ever moves, and only after it expires.
function id(slot: number) {
  return '859d1823-8989-41e9-bdf2-' + String(slot).padStart(12, '0');
}

async function seedWork(
  tx: DbOrTransaction,
  creatorProfileId: string,
  userId: string
) {
  const songs = ['Night Ferry', 'Salt Lantern', 'Glass Harbor'].map(
    (title, i) => ({
      creatorProfileId,
      title,
      slug: title.toLowerCase().replace(' ', '-'),
      metadata: { fixture: marker },
      releaseDate: i === 2 ? null : new Date(Date.UTC(2024, i, 15)),
      status: i === 2 ? 'draft' : 'released',
      totalTracks: 1,
      id: id(10 + i),
    })
  );
  await tx
    .insert(works)
    .values(songs)
    .onConflictDoNothing({ target: works.id });
  await tx
    .insert(workItems)
    .values(
      songs.map(({ title, slug, metadata }, i) => ({
        id: id(20 + i),
        creatorProfileId,
        title,
        slug,
        metadata,
      }))
    )
    .onConflictDoNothing({ target: workItems.id });
  await tx
    .insert(workItemPlacements)
    .values(
      songs.map(({ title, slug, id: releaseId }, i) => ({
        id: id(30 + i),
        releaseId,
        recordingId: id(20 + i),
        title,
        slug,
        trackNumber: 1,
      }))
    )
    .onConflictDoNothing({ target: workItemPlacements.id });

  const plainText = 'Open with Night Ferry. Close with Salt Lantern.';
  const doc = {
    title: 'Ferry set list.txt',
    kind: 'idea' as const,
    content: ideaContent(plainText),
  };
  await tx
    .insert(creatorDocuments)
    .values({
      id: id(40),
      creatorProfileId,
      title: doc.title,
      captureIdempotencyKey: marker,
      stage: 'private_draft',
    })
    .onConflictDoNothing({ target: creatorDocuments.id });
  await tx
    .insert(creatorDocumentRevisions)
    .values({
      ...doc,
      id: id(41),
      documentId: id(40),
      revision: 1,
      plainText,
      contentHash: hashRevision(doc),
      createdByUserId: userId,
    })
    .onConflictDoNothing({ target: creatorDocumentRevisions.id });

  const snapshots = buildCrawlFixtureMerchSnapshots();
  await tx
    .insert(merchCards)
    .values({
      ...snapshots,
      id: id(50),
      creatorProfileId,
      createdByClerkUserId: marker,
      status: 'draft',
      title: 'Night Ferry tee',
      description: 'Midnight blue tour shirt',
      productType: 'T-shirt',
      primaryImageUrl: CRAWL_FIXTURE_MERCH_IMAGE_PATH,
      retailPriceCents: snapshots.pricing.retailPriceCents,
      estimatedPrintfulProductCostCents: 0,
    })
    .onConflictDoNothing({ target: merchCards.id });
  const now = new Date();
  const startDate = new Date(now.getTime() + 30 * day);
  await tx
    .insert(tourDates)
    .values({
      id: id(60),
      profileId: creatorProfileId,
      externalId: marker,
      confirmationStatus: 'confirmed',
      venueName: 'Lantern Room',
      city: 'Austin',
      region: 'TX',
      country: 'US',
      startDate,
    })
    .onConflictDoUpdate({
      target: tourDates.id,
      set: { startDate },
      setWhere: and(
        eq(tourDates.profileId, creatorProfileId),
        eq(tourDates.externalId, marker),
        lte(tourDates.startDate, now)
      ),
    });
}

const names = [
  'Mara Reed',
  'Ivo Pine',
  'Nell Cove',
  'Luca Finch',
  'Jules Rain',
  'Ren Hale',
  'Rae Vale',
  'Sol Lake',
  'Ari Wren',
  'Kit Sage',
  'Mia Field',
  'Dev Birch',
];

export async function seedArtistContent(
  tx: DbOrTransaction,
  creatorProfileId: string,
  userId: string
) {
  // Never attach a placement, revision or action to another profile's row,
  // even if a reserved UUID was already taken.
  const parents = await tx
    .select({ owner: works.creatorProfileId })
    .from(works)
    .where(inArray(works.id, [10, 11, 12].map(id)))
    .unionAll(
      tx
        .select({ owner: workItems.creatorProfileId })
        .from(workItems)
        .where(inArray(workItems.id, [20, 21, 22].map(id)))
    )
    .unionAll(
      tx
        .select({ owner: creatorDocuments.creatorProfileId })
        .from(creatorDocuments)
        .where(eq(creatorDocuments.id, id(40)))
    )
    .unionAll(
      tx
        .select({ owner: audienceMembers.creatorProfileId })
        .from(audienceMembers)
        .where(
          inArray(
            audienceMembers.id,
            names.map((_, i) => id(100 + i))
          )
        )
    );
  if (parents.some(parent => parent.owner !== creatorProfileId))
    throw new Error('Fixture ID belongs to another profile');
  await seedWork(tx, creatorProfileId, userId);
  const now = new Date();
  const fans = names.map((name, i) => {
    const sms = i % 2 === 1;
    const channel = sms ? ('sms' as const) : ('email' as const);
    const lastSeenAt = new Date(now.getTime() - (i === 11 ? 100 : i) * day);
    const contact = {
      email: sms ? null : `ferry-${i}@example.com`,
      phone: sms ? `+151255501${String(i).padStart(2, '0')}` : null,
    };
    return {
      name,
      channel,
      lastSeenAt,
      contact,
      city: i < 2 ? 'Austin' : 'Portland',
      confirmedAt: i < 8 ? lastSeenAt : null,
    };
  });
  // Seed known people directly. A network/device fingerprint is not an identity.
  await tx
    .insert(audienceMembers)
    .values(
      fans.map(
        ({ name, channel, lastSeenAt, contact, city, confirmedAt }, i) => ({
          id: id(100 + i),
          creatorProfileId,
          ...contact,
          displayName: name,
          type: i === 2 ? ('customer' as const) : channel,
          geoCity: city,
          geoCountry: 'US',
          deviceType: 'mobile' as const,
          firstSeenAt: lastSeenAt,
          lastSeenAt,
          visits: i === 11 ? 1 : 4,
          purchaseCount: i === 2 ? 1 : 0,
          hasActiveAlerts: !!confirmedAt,
          activeAlertChannels: confirmedAt ? [channel] : [],
          lastAlertConfirmedAt: confirmedAt,
          attributionSource: marker,
        })
      )
    )
    .onConflictDoNothing({ target: audienceMembers.id });
  await tx
    .insert(notificationSubscriptions)
    .values(
      fans.map(({ name, channel, contact, city, confirmedAt }, i) => ({
        id: id(200 + i),
        creatorProfileId,
        ...contact,
        channel,
        name,
        city,
        source: marker,
        confirmedAt,
        artistEmailOptInAt: i < 4 ? confirmedAt : null,
        ipAddress: i < 2 ? '192.0.2.17' : null,
        preferences: {
          releasePreview: false,
          releaseDay: false,
          newMusic: false,
          tourDates: false,
          merch: false,
          general: false,
          promo: false,
        },
      }))
    )
    .onConflictDoNothing({ target: notificationSubscriptions.id });
  await tx
    .insert(audienceActions)
    .values(
      fans.slice(0, 2).map(({ lastSeenAt }, i) => ({
        id: id(300 + i),
        creatorProfileId,
        audienceMemberId: id(100 + i),
        label: 'Viewed Night Ferry',
        timestamp: lastSeenAt,
        context: {
          ipAddress: '192.0.2.17',
          userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
        },
        sourceKind: marker,
      }))
    )
    .onConflictDoNothing({ target: audienceActions.id });
}
