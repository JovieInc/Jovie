import 'server-only';

import {
  and,
  sql as drizzleSql,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { getBatchCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { captureWarning } from '@/lib/error-tracking';
import { sendsReleaseEmails } from '@/lib/notifications/release-email-cap';
import { logger } from '@/lib/utils/logger';
import { importReleasesFromSpotify } from './spotify-import';

const SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RELEASE_LOOKBACK_MS = 72 * 60 * 60 * 1000;
const MAX_PROFILES_PER_RUN = 4;
const SPOTIFY_POLL_BUDGET_MS = 12_000;
const ENTITLEMENT_BATCH_SIZE = 200;

export async function detectSpotifyReleases(now = new Date()) {
  const signal = AbortSignal.timeout(SPOTIFY_POLL_BUDGET_MS);
  const lastAttempt = creatorProfiles.spotifyReleaseSyncAttemptedAt;
  const due = or(
    isNull(lastAttempt),
    lte(lastAttempt, new Date(now.getTime() - SYNC_INTERVAL_MS))
  );
  const eligible = and(
    due,
    isNotNull(creatorProfiles.spotifyId),
    ne(creatorProfiles.spotifyId, ''),
    exists(
      db
        .select({ one: drizzleSql`1` })
        .from(userProfileClaims)
        .where(
          and(
            eq(userProfileClaims.creatorProfileId, creatorProfiles.id),
            eq(userProfileClaims.role, 'owner')
          )
        )
    ),
    exists(
      db
        .select({ one: drizzleSql`1` })
        .from(notificationSubscriptions)
        .where(
          and(
            eq(notificationSubscriptions.creatorProfileId, creatorProfiles.id),
            isNotNull(notificationSubscriptions.confirmedAt),
            isNull(notificationSubscriptions.unsubscribedAt)
          )
        )
    )
  );

  const selected: {
    id: string;
    spotifyId: string;
    attemptedAt: Date | null;
  }[] = [];
  let cursor: ReturnType<typeof or>;
  while (!signal.aborted && selected.length <= MAX_PROFILES_PER_RUN) {
    const batch = await db
      .select({
        id: creatorProfiles.id,
        spotifyId: creatorProfiles.spotifyId,
        attemptedAt: lastAttempt,
      })
      .from(creatorProfiles)
      .where(and(eligible, cursor))
      .orderBy(drizzleSql`${lastAttempt} asc nulls first`, creatorProfiles.id)
      .limit(ENTITLEMENT_BATCH_SIZE);
    const tail = batch.at(-1);
    if (!tail) break;
    const entitlements = await getBatchCreatorEntitlements(
      batch.map(row => row.id)
    );
    for (const { id, spotifyId, attemptedAt } of batch) {
      const entitlement = entitlements.get(id);
      if (spotifyId && entitlement && sendsReleaseEmails(entitlement)) {
        selected.push({ id, spotifyId, attemptedAt });
        if (selected.length > MAX_PROFILES_PER_RUN) break;
      }
    }
    if (batch.length < ENTITLEMENT_BATCH_SIZE) break;
    const laterId = gt(creatorProfiles.id, tail.id);
    cursor = tail.attemptedAt
      ? or(
          gt(lastAttempt, tail.attemptedAt),
          and(eq(lastAttempt, tail.attemptedAt), laterId)
        )
      : or(isNotNull(lastAttempt), and(isNull(lastAttempt), laterId));
  }

  const waiting = selected.splice(MAX_PROFILES_PER_RUN)[0];
  if (waiting || signal.aborted) {
    await captureWarning('Spotify release detection has overdue work', {
      oldestWaitingAttempt: waiting?.attemptedAt?.toISOString() ?? null,
      budgetExhausted: signal.aborted,
    });
  }
  if (selected.length === 0 || signal.aborted)
    return { attempted: 0, synced: 0, failed: 0, imported: 0 };
  const claimed = await db
    .update(creatorProfiles)
    .set({ spotifyReleaseSyncAttemptedAt: now })
    .where(
      and(
        eligible,
        or(
          ...selected.map(({ id, spotifyId }) =>
            and(
              eq(creatorProfiles.id, id),
              eq(creatorProfiles.spotifyId, spotifyId)
            )
          )
        )
      )
    )
    .returning({ id: creatorProfiles.id });
  const claimedIds = new Set(claimed.map(row => row.id));

  const releaseDateFrom = new Date(now.getTime() - RELEASE_LOOKBACK_MS);
  const results = await Promise.allSettled(
    selected
      .filter(row => claimedIds.has(row.id))
      .map(async ({ id, spotifyId }) => {
        const result = await importReleasesFromSpotify(id, spotifyId, {
          releaseDateFrom,
          discoverLinks: false,
          signal,
        });
        if (!result.success) throw new Error(result.errors.join(' | '));
        return { id, imported: result.imported };
      })
  );

  let failed = 0;
  let imported = 0;
  const successfulIds: string[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      imported += result.value.imported;
      successfulIds.push(result.value.id);
    } else {
      failed++;
      logger.error(
        '[spotify-release-detection] Catalog sync failed',
        result.reason
      );
    }
  }
  if (successfulIds.length) {
    await db
      .update(creatorProfiles)
      .set({ spotifyReleaseSyncedAt: now })
      .where(
        and(inArray(creatorProfiles.id, successfulIds), eq(lastAttempt, now))
      );
  }

  return {
    attempted: results.length,
    synced: results.length - failed,
    failed,
    imported,
  };
}
