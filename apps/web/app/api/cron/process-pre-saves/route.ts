import { and, eq, isNull, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { verifyCronRequest } from '@/lib/cron/auth';
import { db } from '@/lib/db';
import { discogReleases, providerLinks } from '@/lib/db/schema/content';
import { preSaveTokens } from '@/lib/db/schema/pre-save';
import { releaseInstantSql } from '@/lib/discography/release-time-sql';
import { captureError } from '@/lib/error-tracking';
import {
  refreshSpotifyAccessToken,
  saveReleaseToSpotifyLibrary,
} from '@/lib/pre-save/spotify';
import { logger } from '@/lib/utils/logger';
import { mapConcurrent } from '@/lib/utils/map-concurrent';
import { decryptPII, encryptPII } from '@/lib/utils/pii-encryption';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

async function resolveAccessToken(row: {
  id: string;
  encryptedAccessToken: string | null;
  encryptedRefreshToken: string | null;
}): Promise<string | null> {
  const fallbackAccess = row.encryptedAccessToken
    ? decryptPII(row.encryptedAccessToken)
    : null;
  const refreshToken = row.encryptedRefreshToken
    ? decryptPII(row.encryptedRefreshToken)
    : null;

  if (!refreshToken) return fallbackAccess;

  const refreshed = await refreshSpotifyAccessToken(refreshToken);

  await db
    .update(preSaveTokens)
    .set({
      encryptedAccessToken: encryptPII(refreshed.access_token),
      encryptedRefreshToken: refreshed.refresh_token
        ? encryptPII(refreshed.refresh_token)
        : row.encryptedRefreshToken,
      updatedAt: new Date(),
    })
    .where(eq(preSaveTokens.id, row.id));

  return refreshed.access_token;
}

async function findSpotifyExternalId(
  releaseId: string,
  trackId: string | null
): Promise<string | null> {
  const [spotifyLink] = await db
    .select({ externalId: providerLinks.externalId })
    .from(providerLinks)
    .where(
      and(
        eq(providerLinks.providerId, 'spotify'),
        eq(providerLinks.ownerType, trackId ? 'track' : 'release'),
        trackId
          ? eq(providerLinks.trackId, trackId)
          : eq(providerLinks.releaseId, releaseId)
      )
    )
    .limit(1);

  return spotifyLink?.externalId ?? null;
}

async function processPreSaveRow(row: {
  id: string;
  releaseId: string;
  trackId: string | null;
  encryptedRefreshToken: string | null;
  encryptedAccessToken: string | null;
}): Promise<boolean> {
  try {
    // Check for Spotify link first to avoid unnecessary token refresh
    const externalId = await findSpotifyExternalId(row.releaseId, row.trackId);
    if (!externalId) return false;

    const accessToken = await resolveAccessToken(row);
    if (!accessToken) return false;

    await saveReleaseToSpotifyLibrary({
      accessToken,
      spotifyReleaseId: externalId,
      isTrack: !!row.trackId,
    });

    await db
      .update(preSaveTokens)
      .set({ executedAt: new Date(), updatedAt: new Date() })
      .where(eq(preSaveTokens.id, row.id));

    return true;
  } catch (error) {
    logger.error(`[pre-save] Failed to process row ${row.id}:`, error);
    await captureError('Pre-save processing failed', error, {
      route: '/api/cron/process-pre-saves',
      rowId: row.id,
      releaseId: row.releaseId,
    });
    return false;
  }
}

export async function GET(request: Request) {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/process-pre-saves',
  });
  if (authError) return authError;

  const rows = await db
    .select({
      id: preSaveTokens.id,
      releaseId: preSaveTokens.releaseId,
      trackId: preSaveTokens.trackId,
      encryptedRefreshToken: preSaveTokens.encryptedRefreshToken,
      encryptedAccessToken: preSaveTokens.encryptedAccessToken,
    })
    .from(preSaveTokens)
    .innerJoin(discogReleases, eq(discogReleases.id, preSaveTokens.releaseId))
    .where(
      and(
        eq(preSaveTokens.provider, 'spotify'),
        isNull(preSaveTokens.executedAt),
        lte(releaseInstantSql(), new Date())
      )
    )
    .limit(500);

  let processed = 0;
  let failed = 0;

  // Group rows by decrypted refresh token to avoid concurrent token refresh
  // races (Spotify refresh tokens may be single-use). We must decrypt first
  // because encryptPII uses a random IV — the same plaintext produces different
  // ciphertexts, so grouping by encrypted value would never coalesce.
  const groupedByToken = new Map<string, typeof rows>();
  for (const row of rows) {
    const plainToken = row.encryptedRefreshToken
      ? decryptPII(row.encryptedRefreshToken)
      : null;
    const key = plainToken ?? row.id;
    const group = groupedByToken.get(key) ?? [];
    group.push(row);
    groupedByToken.set(key, group);
  }

  await mapConcurrent(Array.from(groupedByToken.values()), 5, async group => {
    for (const row of group) {
      const success = await processPreSaveRow(row);
      if (success) {
        processed += 1;
      } else {
        failed += 1;
      }
    }
  });

  return NextResponse.json(
    { ok: true, processed, failed, total: rows.length },
    { headers: NO_STORE_HEADERS }
  );
}
