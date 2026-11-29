import 'server-only';

import {
  and,
  sql as drizzleSql,
  eq,
  exists,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { hasConfirmedSubscriber } from '@/lib/db/queries/analytics';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { getBatchCreatorEntitlements } from '@/lib/entitlements/creator-plan';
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
    hasConfirmedSubscriber()
  );

  const candidates = await db
    .select({ id: creatorProfiles.id, spotifyId: creatorProfiles.spotifyId })
    .from(creatorProfiles)
    .where(eligible)
    .orderBy(drizzleSql`${lastAttempt} asc nulls first`, creatorProfiles.id);

  const selected: { id: string; spotifyId: string }[] = [];
  for (
    let offset = 0;
    offset < candidates.length &&
    selected.length < MAX_PROFILES_PER_RUN &&
    !signal.aborted;
    offset += ENTITLEMENT_BATCH_SIZE
  ) {
    const batch = candidates.slice(offset, offset + ENTITLEMENT_BATCH_SIZE);
    const entitlements = await getBatchCreatorEntitlements(
      batch.map(row => row.id)
    );
    for (const { id, spotifyId } of batch) {
      const entitlement = entitlements.get(id);
      if (spotifyId && entitlement && sendsReleaseEmails(entitlement)) {
        selected.push({ id, spotifyId });
        if (selected.length === MAX_PROFILES_PER_RUN) break;
      }
    }
  }

  // Claim in a single statement. Recheck eligibility and the Spotify ID in
  // case another invocation took the slot or the connection changed.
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
        return result;
      })
  );

  let failed = 0;
  let imported = 0;
  for (const result of results) {
    if (result.status === 'fulfilled') {
      imported += result.value.imported;
    } else {
      failed++;
      logger.error(
        '[spotify-release-detection] Catalog sync failed',
        result.reason
      );
    }
  }

  return {
    attempted: results.length,
    synced: results.length - failed,
    failed,
    imported,
  };
}
