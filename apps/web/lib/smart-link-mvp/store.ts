import 'server-only';

import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  gte,
  inArray,
  lt,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  type SmartLinkArtistCreditRow,
  type SmartLinkProviderRow,
  smartLinks,
} from '@/lib/db/schema/smart-links';
import {
  findCanonical,
  PROVIDER_MATCH_LIMIT,
  partsOf,
  upcDigits,
} from './canonical';
import { FREE_LINKS_PER_MONTH } from './contract';
import { providerKeysForLink } from './parse-input';
import type { NewStoredLink, SmartLinkStore, StoredLink } from './types';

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
  const match = rows.find(row =>
    providerKeysForLink(row).some(key => keys.includes(key))
  );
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

export interface SmartLinkTakedown {
  readonly code: string;
  /** Destinations the link had, for the audit row and an operator undo. */
  readonly removedProviders: readonly SmartLinkProviderRow[];
}

/**
 * Take one link down for good: every destination goes, so `/l/{code}` and its
 * claim page 404. The row stays, so the same song cannot get a new link.
 * Returns null when no such link exists (or it isn't `createdByUserId`'s).
 */
export async function takeDownSmartLink(
  code: string,
  createdByUserId?: string
): Promise<SmartLinkTakedown | null> {
  const where = createdByUserId
    ? and(
        eq(smartLinks.code, code),
        eq(smartLinks.createdByUserId, createdByUserId)
      )
    : eq(smartLinks.code, code);
  const [link] = await db
    .select({ providers: smartLinks.providers })
    .from(smartLinks)
    .where(where)
    .limit(1);
  if (!link) return null;
  if (link.providers.length > 0) {
    await db.update(smartLinks).set({ providers: [] }).where(where);
  }
  return { code, removedProviders: link.providers };
}

export async function recordSmartLinkArrival(code: string): Promise<void> {
  await db
    .update(smartLinks)
    .set({
      clickCount: drizzleSql`${smartLinks.clickCount} + 1`,
    })
    .where(eq(smartLinks.code, code));
}
