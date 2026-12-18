import 'server-only';

import { and, asc, sql as drizzleSql, eq, isNull, or } from 'drizzle-orm';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  providerLinks,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import type { LinkProvider } from './contract';
import {
  type ProviderKeyParts,
  providerKeyForUrl,
  providerKeyParts,
} from './parse-input';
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

function linkProvider(row: { providerId: string; url: string }): LinkProvider {
  const config = PROVIDER_CONFIG[row.providerId as ProviderKey];
  return {
    key: row.providerId,
    label: config?.label ?? row.providerId,
    url: row.url,
  };
}

function uniqueProviders(
  rows: readonly { providerId: string; url: string }[]
): LinkProvider[] {
  const byProvider = new Map<string, LinkProvider>();
  for (const row of rows) {
    if (!byProvider.has(row.providerId)) {
      byProvider.set(row.providerId, linkProvider(row));
    }
  }
  return [...byProvider.values()];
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

async function releaseLinkRows(releaseId: string) {
  return db
    .select({ providerId: providerLinks.providerId, url: providerLinks.url })
    .from(providerLinks)
    .where(
      and(
        eq(providerLinks.ownerType, 'release'),
        eq(providerLinks.releaseId, releaseId)
      )
    );
}

async function recordingLinkRows(recordingId: string) {
  return db
    .select({ providerId: providerLinks.providerId, url: providerLinks.url })
    .from(providerLinks)
    .innerJoin(
      discogReleaseTracks,
      eq(discogReleaseTracks.id, providerLinks.releaseTrackId)
    )
    .where(
      and(
        eq(providerLinks.ownerType, 'release_track'),
        eq(discogReleaseTracks.recordingId, recordingId)
      )
    );
}

/**
 * The page for one recording: its single when it has one, else its track page
 * on the smallest release. The bare recording slug is the last resort.
 */
async function canonicalRecording(row: {
  recordingId: string;
  slug: string;
  title: string;
  username: string;
  artist: string | null;
}): Promise<CanonicalRelease> {
  const [appearance] = await db
    .select({
      releaseId: discogReleases.id,
      releaseSlug: discogReleases.slug,
      trackSlug: discogReleaseTracks.slug,
      totalTracks: discogReleases.totalTracks,
      artworkUrl: discogReleases.artworkUrl,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleases.id, discogReleaseTracks.releaseId)
    )
    .where(
      and(
        eq(discogReleaseTracks.recordingId, row.recordingId),
        isNull(discogReleases.deletedAt)
      )
    )
    .orderBy(asc(discogReleases.totalTracks), asc(discogReleases.releaseDate))
    .limit(1);
  const single = appearance !== undefined && appearance.totalTracks <= 1;
  const path = !appearance
    ? row.slug
    : single
      ? appearance.releaseSlug
      : `${appearance.releaseSlug}/${appearance.trackSlug}`;
  const [trackLinks, singleLinks] = await Promise.all([
    recordingLinkRows(row.recordingId),
    single ? releaseLinkRows(appearance.releaseId) : Promise.resolve([]),
  ]);
  return {
    pageUrl: `${BASE_URL}/${row.username}/${path}`,
    title: row.title,
    artist: row.artist,
    artworkUrl: appearance?.artworkUrl ?? null,
    providers: uniqueProviders([...trackLinks, ...singleLinks]),
  };
}

async function canonicalByIsrc(isrc: string): Promise<CanonicalRelease | null> {
  const [row] = await db
    .select({
      recordingId: discogRecordings.id,
      slug: discogRecordings.slug,
      title: discogRecordings.title,
      username: creatorProfiles.usernameNormalized,
      artist: creatorProfiles.displayName,
    })
    .from(discogRecordings)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, discogRecordings.creatorProfileId)
    )
    .where(
      and(eq(discogRecordings.isrc, isrc), eq(creatorProfiles.isPublic, true))
    )
    .limit(1);
  if (!row?.username) return null;
  return canonicalRecording({ ...row, username: row.username });
}

async function canonicalRelease(row: {
  releaseId: string;
  slug: string;
  title: string;
  artworkUrl: string | null;
  username: string | null;
  artist: string | null;
}): Promise<CanonicalRelease | null> {
  if (!row.username) return null;
  return {
    pageUrl: `${BASE_URL}/${row.username}/${row.slug}`,
    title: row.title,
    artist: row.artist,
    artworkUrl: row.artworkUrl,
    providers: uniqueProviders(await releaseLinkRows(row.releaseId)),
  };
}

const releaseColumns = {
  releaseId: discogReleases.id,
  slug: discogReleases.slug,
  title: discogReleases.title,
  artworkUrl: discogReleases.artworkUrl,
  username: creatorProfiles.usernameNormalized,
  artist: creatorProfiles.displayName,
};

async function canonicalByAlbumKeys(
  keys: readonly string[]
): Promise<CanonicalRelease | null> {
  const parts = partsOf(keys).filter(part => part.scope === 'album');
  if (parts.length === 0) return null;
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
    .limit(PROVIDER_MATCH_LIMIT);
  const match = rows.find(row =>
    catalogRowKeys(row, 'album').some(key => keys.includes(key))
  );
  return match ? canonicalRelease(match) : null;
}

async function canonicalByTrackKeys(
  keys: readonly string[]
): Promise<CanonicalRelease | null> {
  const parts = partsOf(keys).filter(part => part.scope === 'track');
  if (parts.length === 0) return null;
  const rows = await db
    .select({
      recordingId: discogRecordings.id,
      slug: discogRecordings.slug,
      title: discogRecordings.title,
      username: creatorProfiles.usernameNormalized,
      artist: creatorProfiles.displayName,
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
    .limit(PROVIDER_MATCH_LIMIT);
  const match = rows.find(
    row =>
      row.username &&
      catalogRowKeys(row, 'track').some(key => keys.includes(key))
  );
  if (!match?.username) return null;
  return canonicalRecording({ ...match, username: match.username });
}

async function canonicalByUpc(upc: string): Promise<CanonicalRelease | null> {
  const digits = upcDigits(upc);
  if (!digits) return null;
  const [row] = await db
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
    .limit(1);
  return row ? canonicalRelease(row) : null;
}

/** A claimed public release or recording page for any of these ids. */
export async function findCanonical(
  input: LinkIdentity
): Promise<CanonicalRelease | null> {
  if (input.isrc) {
    const byIsrc = await canonicalByIsrc(input.isrc);
    if (byIsrc) return byIsrc;
  }
  const keys = input.providerKeys ?? [];
  const byKey =
    (await canonicalByAlbumKeys(keys)) ?? (await canonicalByTrackKeys(keys));
  if (byKey) return byKey;
  return input.upc ? canonicalByUpc(input.upc) : null;
}
