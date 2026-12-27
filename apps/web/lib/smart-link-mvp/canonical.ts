import 'server-only';

import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  inArray,
  isNull,
  or,
} from 'drizzle-orm';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  providerLinks,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  firstServedCanonical,
  type PublicRouteReader,
  type RouteCandidate,
  recordingRoutes,
} from './canonical-route';
import {
  type ProviderKeyParts,
  providerKeyForUrl,
  providerKeyParts,
} from './parse-input';
import { readPublicRoute } from './public-route';
import type { CanonicalRelease, LinkIdentity } from './types';

/** Stored link rows the candidate prefilter may return before exact checks. */
export const PROVIDER_MATCH_LIMIT = 20;

export function partsOf(keys: readonly string[]): ProviderKeyParts[] {
  return keys.flatMap(key => {
    const parts = providerKeyParts(key);
    return parts ? [parts] : [];
  });
}

/** Leading zeros differ between UPC-A and EAN-13 for one barcode. */
export function upcDigits(upc: string): string {
  return upc.replace(/^0+/, '');
}

/** The dedupe key a catalog provider link row answers to. */
function catalogRowKeys(
  row: { providerId: string; externalId: string | null; url: string },
  scope: 'album' | 'track'
): string[] {
  const keys = [providerKeyForUrl(row.url)];
  if (row.externalId) {
    keys.push(
      `${scope === 'album' ? 'album:' : ''}${row.providerId}:${row.externalId}`
    );
  }
  return keys.filter((key): key is string => Boolean(key));
}

function catalogRowFilter(parts: readonly ProviderKeyParts[]) {
  return or(
    ...parts.map(part =>
      and(
        eq(providerLinks.providerId, part.provider),
        or(
          eq(providerLinks.externalId, part.id),
          drizzleSql`${providerLinks.url} like ${`%${part.id}%`}`
        )
      )
    )
  );
}

/** Every non-deleted release each recording appears on, with its owner. */
async function appearancesOf(recordingIds: readonly string[]) {
  if (recordingIds.length === 0) return [];
  const rows = await db
    .select({
      recordingId: discogReleaseTracks.recordingId,
      username: creatorProfiles.usernameNormalized,
      releaseId: discogReleases.id,
      releaseSlug: discogReleases.slug,
      trackSlug: discogReleaseTracks.slug,
      totalTracks: discogReleases.totalTracks,
      releaseDate: discogReleases.releaseDate,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleases.id, discogReleaseTracks.releaseId)
    )
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogReleases.creatorProfileId)
    )
    .where(
      and(
        inArray(discogReleaseTracks.recordingId, [...recordingIds]),
        isNull(discogReleases.deletedAt),
        eq(creatorProfiles.isPublic, true)
      )
    )
    .orderBy(asc(discogReleases.id), asc(discogReleaseTracks.id))
    .limit(PROVIDER_MATCH_LIMIT);
  return rows.flatMap(row =>
    row.username ? [{ ...row, username: row.username }] : []
  );
}

async function recordingCandidates(
  recordingIds: readonly string[]
): Promise<RouteCandidate[]> {
  const unique = [...new Set(recordingIds)];
  return recordingRoutes(unique, await appearancesOf(unique));
}

async function isrcCandidates(isrc: string): Promise<RouteCandidate[]> {
  const rows = await db
    .select({ recordingId: discogRecordings.id })
    .from(discogRecordings)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogRecordings.creatorProfileId)
    )
    .where(
      and(eq(discogRecordings.isrc, isrc), eq(creatorProfiles.isPublic, true))
    )
    .orderBy(asc(discogRecordings.createdAt), asc(discogRecordings.id))
    .limit(PROVIDER_MATCH_LIMIT);
  return recordingCandidates(rows.map(row => row.recordingId));
}

function releaseCandidate(row: {
  releaseId: string;
  slug: string;
  username: string | null;
}): RouteCandidate[] {
  if (!row.username) return [];
  return [
    {
      route: { username: row.username, slug: row.slug, trackSlug: null },
      target: { kind: 'release', releaseId: row.releaseId },
    },
  ];
}

const releaseColumns = {
  releaseId: discogReleases.id,
  slug: discogReleases.slug,
  username: creatorProfiles.usernameNormalized,
};

async function albumKeyCandidates(
  keys: readonly string[]
): Promise<RouteCandidate[]> {
  const parts = partsOf(keys).filter(part => part.scope === 'album');
  if (parts.length === 0) return [];
  const rows = await db
    .select({
      ...releaseColumns,
      providerId: providerLinks.providerId,
      externalId: providerLinks.externalId,
      url: providerLinks.url,
    })
    .from(providerLinks)
    .innerJoin(discogReleases, eq(discogReleases.id, providerLinks.releaseId))
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogReleases.creatorProfileId)
    )
    .where(
      and(
        eq(providerLinks.ownerType, 'release'),
        isNull(discogReleases.deletedAt),
        eq(creatorProfiles.isPublic, true),
        catalogRowFilter(parts)
      )
    )
    .orderBy(asc(discogReleases.releaseDate), asc(discogReleases.id))
    .limit(PROVIDER_MATCH_LIMIT);
  return rows
    .filter(row => catalogRowKeys(row, 'album').some(key => keys.includes(key)))
    .flatMap(releaseCandidate);
}

async function trackKeyCandidates(
  keys: readonly string[]
): Promise<RouteCandidate[]> {
  const parts = partsOf(keys).filter(part => part.scope === 'track');
  if (parts.length === 0) return [];
  const rows = await db
    .select({
      recordingId: discogRecordings.id,
      providerId: providerLinks.providerId,
      externalId: providerLinks.externalId,
      url: providerLinks.url,
    })
    .from(providerLinks)
    .innerJoin(
      discogReleaseTracks,
      eq(discogReleaseTracks.id, providerLinks.releaseTrackId)
    )
    .innerJoin(
      discogRecordings,
      eq(discogRecordings.id, discogReleaseTracks.recordingId)
    )
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogRecordings.creatorProfileId)
    )
    .where(
      and(
        eq(providerLinks.ownerType, 'release_track'),
        eq(creatorProfiles.isPublic, true),
        catalogRowFilter(parts)
      )
    )
    .orderBy(asc(discogRecordings.createdAt), asc(discogRecordings.id))
    .limit(PROVIDER_MATCH_LIMIT);
  return recordingCandidates(
    rows
      .filter(row =>
        catalogRowKeys(row, 'track').some(key => keys.includes(key))
      )
      .map(row => row.recordingId)
  );
}

async function upcCandidates(upc: string): Promise<RouteCandidate[]> {
  const digits = upcDigits(upc);
  if (!digits) return [];
  const rows = await db
    .select(releaseColumns)
    .from(discogReleases)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogReleases.creatorProfileId)
    )
    .where(
      and(
        drizzleSql`ltrim(${discogReleases.upc}, '0') = ${digits}`,
        isNull(discogReleases.deletedAt),
        eq(creatorProfiles.isPublic, true)
      )
    )
    .orderBy(asc(discogReleases.releaseDate), asc(discogReleases.id))
    .limit(PROVIDER_MATCH_LIMIT);
  return rows.flatMap(releaseCandidate);
}

/**
 * A claimed public release or recording page for any of these ids, returned
 * only when the signed-out page reader serves that exact release or recording
 * with a playable provider. Candidates are tried in a fixed order: ISRC, then
 * album keys, then track keys, then UPC.
 */
export async function findCanonical(
  input: LinkIdentity,
  reader: PublicRouteReader = readPublicRoute
): Promise<CanonicalRelease | null> {
  const keys = input.providerKeys ?? [];
  const sources: Array<() => Promise<RouteCandidate[]>> = [
    async () => (input.isrc ? isrcCandidates(input.isrc) : []),
    () => albumKeyCandidates(keys),
    () => trackKeyCandidates(keys),
    async () => (input.upc ? upcCandidates(input.upc) : []),
  ];
  for (const source of sources) {
    const found = await firstServedCanonical(await source(), reader, BASE_URL);
    if (found) return found;
  }
  return null;
}
