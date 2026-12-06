import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  inArray,
  isNull,
  lt,
  or,
} from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import {
  type WorkIdentityKind,
  workIdentityClaims,
} from '@/lib/db/schema/work-access';

/**
 * Atomic work identity: a release exists on Jovie once. An import reserves the
 * work's UPC and store album IDs before it creates anything, so two imports of
 * the same work can never both create it. Every function takes the database
 * handle so imports, server actions and the PGlite evals run the same code.
 */

/**
 * A reservation whose import never bound a release (crash, timeout) may be
 * taken over after this long. Imports bind within seconds.
 */
export const WORK_IDENTITY_RESERVATION_TTL_MS = 15 * 60 * 1000;

export interface WorkIdentity {
  readonly kind: WorkIdentityKind;
  readonly value: string;
}

/** Normalize and dedupe identities; blank values are dropped. */
export function normalizeWorkIdentities(
  identities: readonly WorkIdentity[]
): WorkIdentity[] {
  const seen = new Set<string>();
  const out: WorkIdentity[] = [];
  for (const identity of identities) {
    const value =
      identity.kind === 'upc'
        ? identity.value.replace(/\D+/g, '').replace(/^0+(?=\d{12,})/, '')
        : identity.value.trim();
    if (!value) continue;
    const key = `${identity.kind}:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: identity.kind, value });
  }
  return out;
}

export type WorkIdentityReservation =
  | { readonly status: 'ours' }
  | {
      readonly status: 'owned_elsewhere';
      readonly ownerProfileId: string;
      /** Null while the winning import has not bound its release yet. */
      readonly releaseId: string | null;
    };

function identityMatch(identities: readonly WorkIdentity[]) {
  return or(
    ...identities.map(identity =>
      and(
        eq(workIdentityClaims.kind, identity.kind),
        eq(workIdentityClaims.value, identity.value)
      )
    )
  );
}

/**
 * A work that is already on Jovie from before identity claims existed: the
 * earliest live release of another profile with the same UPC or provider
 * album ID. Claims it for that release so later imports hit the fast path.
 */
function upcStoredForms(normalized: string): string[] {
  const digits = normalized.replace(/^0+/, '');
  return [normalized, ...[12, 13, 14].map(len => digits.padStart(len, '0'))];
}

async function claimLegacyCanonicalRelease(
  database: DbOrTransaction,
  ownerProfileIdToSkip: string,
  identities: readonly WorkIdentity[]
): Promise<void> {
  // Stored UPCs predate normalisation, so match the 12/13/14-digit forms.
  const upcs = [
    ...new Set(
      identities
        .filter(i => i.kind === 'upc')
        .flatMap(i => upcStoredForms(i.value))
    ),
  ];
  const spotifyIds = identities
    .filter(i => i.kind === 'spotify_album')
    .map(i => i.value);
  const appleIds = identities
    .filter(i => i.kind === 'apple_music_album')
    .map(i => i.value);
  const matchers = [
    upcs.length > 0 ? inArray(discogReleases.upc, upcs) : undefined,
    spotifyIds.length > 0
      ? inArray(
          drizzleSql<string>`${discogReleases.metadata} ->> 'spotifyId'`,
          spotifyIds
        )
      : undefined,
    appleIds.length > 0
      ? inArray(
          drizzleSql<string>`${discogReleases.metadata} ->> 'appleMusicAlbumId'`,
          appleIds
        )
      : undefined,
  ].filter(Boolean);
  if (matchers.length === 0) return;

  const [legacy] = await database
    .select({
      id: discogReleases.id,
      creatorProfileId: discogReleases.creatorProfileId,
    })
    .from(discogReleases)
    .where(
      and(
        isNull(discogReleases.deletedAt),
        drizzleSql`${discogReleases.creatorProfileId} <> ${ownerProfileIdToSkip}`,
        or(...matchers)
      )
    )
    .orderBy(asc(discogReleases.createdAt), asc(discogReleases.id))
    .limit(1);
  if (!legacy) return;

  const now = new Date();
  await database
    .insert(workIdentityClaims)
    .values(
      identities.map(identity => ({
        kind: identity.kind,
        value: identity.value,
        ownerProfileId: legacy.creatorProfileId,
        releaseId: legacy.id,
        reservedAt: now,
        boundAt: now,
      }))
    )
    .onConflictDoNothing();
}

/**
 * Reserve a work's identities for `ownerProfileId` before creating its
 * release. Race-safe: the unique (kind, value) index decides one winner;
 * everyone else gets `owned_elsewhere`. Idempotent for the same owner.
 * When any identity belongs to someone else, this call's fresh, unbound
 * reservations are released so they never block the real owner.
 */
export async function reserveWorkIdentities(
  database: DbOrTransaction,
  input: {
    readonly ownerProfileId: string;
    readonly identities: readonly WorkIdentity[];
    readonly now?: Date;
  }
): Promise<WorkIdentityReservation> {
  const identities = normalizeWorkIdentities(input.identities);
  if (identities.length === 0) return { status: 'ours' };
  const now = input.now ?? new Date();

  await claimLegacyCanonicalRelease(database, input.ownerProfileId, identities);

  const inserted = await database
    .insert(workIdentityClaims)
    .values(
      identities.map(identity => ({
        kind: identity.kind,
        value: identity.value,
        ownerProfileId: input.ownerProfileId,
        reservedAt: now,
      }))
    )
    .onConflictDoNothing()
    .returning({ id: workIdentityClaims.id });
  const freshIds = inserted.map(row => row.id);

  const rows = await database
    .select()
    .from(workIdentityClaims)
    .where(identityMatch(identities));

  const staleBefore = new Date(
    now.getTime() - WORK_IDENTITY_RESERVATION_TTL_MS
  );
  let conflict: WorkIdentityReservation | null = null;
  for (const row of rows) {
    if (row.ownerProfileId === input.ownerProfileId) continue;
    if (row.releaseId === null && row.reservedAt < staleBefore) {
      // Abandoned reservation: take it over only if nobody else did first.
      const [taken] = await database
        .update(workIdentityClaims)
        .set({ ownerProfileId: input.ownerProfileId, reservedAt: now })
        .where(
          and(
            eq(workIdentityClaims.id, row.id),
            isNull(workIdentityClaims.releaseId),
            lt(workIdentityClaims.reservedAt, staleBefore)
          )
        )
        .returning({ id: workIdentityClaims.id });
      if (taken) continue;
    }
    // Prefer a conflict that already points at a release.
    if (
      !conflict ||
      (conflict.status === 'owned_elsewhere' && !conflict.releaseId)
    ) {
      conflict = {
        status: 'owned_elsewhere',
        ownerProfileId: row.ownerProfileId,
        releaseId: row.releaseId,
      };
    }
  }

  if (conflict) {
    if (freshIds.length > 0) {
      await database
        .delete(workIdentityClaims)
        .where(
          and(
            inArray(workIdentityClaims.id, freshIds),
            isNull(workIdentityClaims.releaseId)
          )
        );
    }
    return conflict;
  }
  return { status: 'ours' };
}

/** Point the owner's reservations at the release that now exists. */
export async function bindWorkIdentities(
  database: DbOrTransaction,
  input: {
    readonly ownerProfileId: string;
    readonly releaseId: string;
    readonly identities: readonly WorkIdentity[];
    readonly now?: Date;
  }
): Promise<number> {
  const identities = normalizeWorkIdentities(input.identities);
  if (identities.length === 0) return 0;
  const bound = await database
    .update(workIdentityClaims)
    .set({ releaseId: input.releaseId, boundAt: input.now ?? new Date() })
    .where(
      and(
        eq(workIdentityClaims.ownerProfileId, input.ownerProfileId),
        or(
          isNull(workIdentityClaims.releaseId),
          eq(workIdentityClaims.releaseId, input.releaseId)
        ),
        identityMatch(identities)
      )
    )
    .returning({ id: workIdentityClaims.id });
  return bound.length;
}
