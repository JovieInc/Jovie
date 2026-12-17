import 'server-only';

import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
} from 'drizzle-orm';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  providerLinks,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type SmartLinkArtistCreditRow,
  type SmartLinkProviderRow,
  smartLinks,
} from '@/lib/db/schema/smart-links';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import { FREE_LINKS_PER_MONTH, type LinkProvider } from './contract';
import {
  type ProviderKeyParts,
  providerKeyForUrl,
  providerKeyParts,
  providerKeysForLink,
} from './parse-input';
import type {
  CanonicalRelease,
  LinkIdentity,
  NewStoredLink,
  SmartLinkStore,
  StoredLink,
} from './types';

function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (record.code === '23505') return true;
    if (
      typeof record.message === 'string' &&
      /duplicate key|unique/i.test(record.message)
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function stored(row: {
  code: string;
  query: string;
  kind: string;
  title: string | null;
  artistName: string | null;
  artworkUrl: string | null;
  providers: SmartLinkProviderRow[];
  isrc: string | null;
  upc: string | null;
  providerKey: string | null;
  createdByUserId: string | null;
}): StoredLink {
  return {
    code: row.code,
    query: row.query,
    kind: row.kind === 'artist' ? 'artist' : 'track',
    title: row.title,
    artistName: row.artistName,
    artworkUrl: row.artworkUrl,
    providers: row.providers,
    isrc: row.isrc,
    upc: row.upc,
    providerKey: row.providerKey,
    createdByUserId: row.createdByUserId,
  };
}

/** Stored link rows the candidate prefilter may return before exact checks. */
const PROVIDER_MATCH_LIMIT = 20;

function partsOf(keys: readonly string[]): ProviderKeyParts[] {
  return keys.flatMap(key => {
    const parts = providerKeyParts(key);
    return parts ? [parts] : [];
  });
}

/** Leading zeros differ between UPC-A and EAN-13 for one barcode. */
function upcDigits(upc: string): string {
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

async function findCanonical(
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

async function findByProviderKeys(
  keys: readonly string[]
): Promise<StoredLink | null> {
  const parts = partsOf(keys);
  if (keys.length === 0) return null;
  const rows = await db
    .select()
    .from(smartLinks)
    .where(
      or(
        inArray(smartLinks.providerKey, [...keys]),
        ...parts.map(
          part =>
            drizzleSql`${smartLinks.providers}::text like ${`%${part.id}%`}`
        )
      )
    )
    .orderBy(asc(smartLinks.createdAt))
    .limit(PROVIDER_MATCH_LIMIT);
  const own = rows.find(
    row => row.providerKey !== null && keys.includes(row.providerKey)
  );
  const listed = rows.find(row =>
    providerKeysForLink(row).some(key => keys.includes(key))
  );
  const match = own ?? listed;
  return match ? stored(match) : null;
}

function nextUtcMonth(month: Date): Date {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
}

function actorIdFor(row: NewStoredLink): string {
  if (row.createdByUserId) return row.createdByUserId;
  if (row.anonymousSubjectHash) return `anon:${row.anonymousSubjectHash}`;
  return 'system_ingestion';
}

export function createSmartLinkStore(): SmartLinkStore {
  return {
    async findByIsrc(isrc) {
      const [row] = await db
        .select()
        .from(smartLinks)
        .where(eq(smartLinks.isrc, isrc))
        .limit(1);
      return row ? stored(row) : null;
    },
    async findByUpc(upc) {
      const digits = upcDigits(upc);
      if (!digits) return null;
      const [row] = await db
        .select()
        .from(smartLinks)
        .where(
          and(
            drizzleSql`ltrim(${smartLinks.upc}, '0') = ${digits}`,
            drizzleSql`${smartLinks.providerKey} like 'album:%'`
          )
        )
        .orderBy(asc(smartLinks.createdAt))
        .limit(1);
      return row ? stored(row) : null;
    },
    findByProviderKeys,
    findCanonical,
    async countAnonymousInMonth(subjectHash, month) {
      const [row] = await db
        .select({
          total: drizzleSql<number>`count(*)::int`,
        })
        .from(smartLinks)
        .where(
          and(
            eq(smartLinks.anonymousSubjectHash, subjectHash),
            gte(smartLinks.createdAt, month),
            lt(smartLinks.createdAt, nextUtcMonth(month))
          )
        );
      return Number(row?.total ?? 0);
    },
    async insertWithQuota(row) {
      try {
        return await runAtomicDbOperation(
          async tx => {
            if (row.anonymousSubjectHash) {
              if (!row.anonymousMonth) {
                throw new Error('Missing quota month');
              }
              const [countRow] = await tx
                .select({
                  total: drizzleSql<number>`count(*)::int`,
                })
                .from(smartLinks)
                .where(
                  and(
                    eq(
                      smartLinks.anonymousSubjectHash,
                      row.anonymousSubjectHash
                    ),
                    gte(smartLinks.createdAt, row.anonymousMonth),
                    lt(smartLinks.createdAt, nextUtcMonth(row.anonymousMonth))
                  )
                );
              if (Number(countRow?.total ?? 0) >= FREE_LINKS_PER_MONTH) {
                return 'conflict' as const;
              }
            }

            const [inserted] = await tx
              .insert(smartLinks)
              .values({
                code: row.code,
                query: row.query,
                kind: row.kind,
                title: row.title,
                artistName: row.artistName,
                artworkUrl: row.artworkUrl,
                providers: [...row.providers] as SmartLinkProviderRow[],
                isrc: row.isrc,
                upc: row.upc,
                providerKey: row.providerKey,
                createdByUserId: row.createdByUserId,
                anonymousSubjectHash: row.anonymousSubjectHash,
                createdAt: row.createdAt,
              })
              .returning();
            if (!inserted) return 'conflict' as const;
            return stored(inserted);
          },
          {
            actorId: actorIdFor(row),
            retry: 'serialization',
            ...(row.createdByUserId ? {} : { system: true as const }),
          }
        );
      } catch (error) {
        if (isUniqueViolation(error)) return 'conflict';
        throw error;
      }
    },
  };
}

export async function findSmartLinkByCode(
  code: string
): Promise<StoredLink | null> {
  const [row] = await db
    .select()
    .from(smartLinks)
    .where(eq(smartLinks.code, code))
    .limit(1);
  return row ? stored(row) : null;
}

/** A link with its artist credits, for the public link and claim pages. */
export interface SmartLinkPageRecord extends StoredLink {
  readonly artistCredits: readonly SmartLinkArtistCreditRow[] | null;
  readonly artistCreditsCheckedAt: Date | null;
}

export async function findSmartLinkPageByCode(
  code: string
): Promise<SmartLinkPageRecord | null> {
  const [row] = await db
    .select()
    .from(smartLinks)
    .where(eq(smartLinks.code, code))
    .limit(1);
  if (!row) return null;
  return {
    ...stored(row),
    artistCredits: row.artistCredits ?? null,
    artistCreditsCheckedAt: row.artistCreditsCheckedAt ?? null,
  };
}

export async function recordSmartLinkClick(code: string): Promise<void> {
  await db
    .update(smartLinks)
    .set({
      clickCount: drizzleSql`${smartLinks.clickCount} + 1`,
    })
    .where(eq(smartLinks.code, code));
}
