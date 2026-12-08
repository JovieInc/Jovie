import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import type { DbOrTransaction } from '@/lib/db';
import {
  artists,
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  recordingArtists,
  releaseArtists,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type WorkAccessGrant,
  type WorkAccessStatus,
  workAccessGrants,
} from '@/lib/db/schema/work-access';
import {
  decideSharedWorkAccess,
  type SharedWorkDecision,
  verifiedSpotifyArtistIdFromRecord,
  type WorkAccessRole,
  type WorkCreditForAccess,
} from './collaboration-policy';
import {
  reserveWorkIdentities,
  type WorkIdentity,
} from './work-identity.server';

export {
  bindWorkIdentities,
  normalizeWorkIdentities,
  reserveWorkIdentities,
  WORK_IDENTITY_RESERVATION_TTL_MS,
  type WorkIdentity,
  type WorkIdentityReservation,
} from './work-identity.server';

/**
 * Shared works: credited-artist access to a work someone else owns (see
 * collaboration-policy.ts for the rules). Every function takes the database
 * handle so imports, server actions and the PGlite evals run the same code.
 */

/** Release-level and track-level artist credits on a work. */
export async function loadWorkCreditsForAccess(
  database: DbOrTransaction,
  releaseId: string
): Promise<WorkCreditForAccess[]> {
  const select = {
    artistId: artists.id,
    spotifyId: artists.spotifyId,
    creatorProfileId: artists.creatorProfileId,
  };
  const releaseRows = await database
    .select({ ...select, role: releaseArtists.role })
    .from(releaseArtists)
    .innerJoin(artists, eq(releaseArtists.artistId, artists.id))
    .where(eq(releaseArtists.releaseId, releaseId));
  const trackRows = await database
    .select({ ...select, role: recordingArtists.role })
    .from(discogReleaseTracks)
    .innerJoin(
      discogRecordings,
      eq(discogReleaseTracks.recordingId, discogRecordings.id)
    )
    .innerJoin(
      recordingArtists,
      eq(recordingArtists.recordingId, discogRecordings.id)
    )
    .innerJoin(artists, eq(recordingArtists.artistId, artists.id))
    .where(eq(discogReleaseTracks.releaseId, releaseId));
  return [...releaseRows, ...trackRows];
}

export async function loadVerifiedSpotifyArtistId(
  database: DbOrTransaction,
  profileId: string
): Promise<string | null> {
  const [profile] = await database
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  return verifiedSpotifyArtistIdFromRecord(
    readClaimVerification(profile?.settings)
  );
}

async function decideForRelease(
  database: DbOrTransaction,
  granteeProfileId: string,
  releaseId: string
): Promise<SharedWorkDecision | null> {
  const [release] = await database
    .select({ ownerProfileId: discogReleases.creatorProfileId })
    .from(discogReleases)
    .where(
      and(eq(discogReleases.id, releaseId), isNull(discogReleases.deletedAt))
    )
    .limit(1);
  if (!release) return null;
  const [credits, verifiedSpotifyArtistId] = await Promise.all([
    loadWorkCreditsForAccess(database, releaseId),
    loadVerifiedSpotifyArtistId(database, granteeProfileId),
  ]);
  return decideSharedWorkAccess({
    ownerProfileId: release.ownerProfileId,
    requester: { profileId: granteeProfileId, verifiedSpotifyArtistId },
    credits,
  });
}

/**
 * Write what a decision means. Owner decisions stand: a verified grant never
 * overrides `denied` or `revoked`; `available` never downgrades anything.
 */
async function applyDecision(
  database: DbOrTransaction,
  input: {
    readonly releaseId: string;
    readonly granteeProfileId: string;
    readonly decision: SharedWorkDecision;
    readonly now: Date;
  }
): Promise<WorkAccessGrant | null> {
  const { decision, now } = input;
  if (decision.kind === 'grant') {
    await database
      .insert(workAccessGrants)
      .values({
        releaseId: input.releaseId,
        granteeProfileId: input.granteeProfileId,
        artistId: decision.artistId,
        status: 'granted',
        source: decision.source,
        decidedAt: now,
      })
      .onConflictDoUpdate({
        target: [workAccessGrants.releaseId, workAccessGrants.granteeProfileId],
        set: {
          status: 'granted',
          source: decision.source,
          artistId: decision.artistId,
          decidedAt: now,
          updatedAt: now,
        },
        setWhere: inArray(workAccessGrants.status, ['available', 'pending']),
      });
  } else if (decision.kind === 'available') {
    await database
      .insert(workAccessGrants)
      .values({
        releaseId: input.releaseId,
        granteeProfileId: input.granteeProfileId,
        artistId: decision.artistId,
        status: 'available',
      })
      .onConflictDoNothing();
  } else {
    return null;
  }
  return getWorkAccessGrant(database, input.releaseId, input.granteeProfileId);
}

export async function getWorkAccessGrant(
  database: DbOrTransaction,
  releaseId: string,
  granteeProfileId: string
): Promise<WorkAccessGrant | null> {
  const [row] = await database
    .select()
    .from(workAccessGrants)
    .where(
      and(
        eq(workAccessGrants.releaseId, releaseId),
        eq(workAccessGrants.granteeProfileId, granteeProfileId)
      )
    )
    .limit(1);
  return row ?? null;
}

export type IngestOwnership =
  /** No one else has this work: create (or update) the importer's release. */
  | { readonly kind: 'create' }
  /** Already on Jovie under another profile: no duplicate is created. */
  | {
      readonly kind: 'shared';
      readonly releaseId: string;
      readonly decision: SharedWorkDecision['kind'];
      readonly grant: WorkAccessGrant | null;
    }
  /** Another import is creating it right now; retry on the next import. */
  | { readonly kind: 'in_flight'; readonly ownerProfileId: string };

/**
 * The atomic ingest step. Call before creating a release the importer does
 * not already own. On `create`, create the release, then `bindWorkIdentities`.
 */
export async function resolveIngestOwnership(
  database: DbOrTransaction,
  input: {
    readonly profileId: string;
    readonly identities: readonly WorkIdentity[];
    readonly now?: Date;
  }
): Promise<IngestOwnership> {
  const now = input.now ?? new Date();
  const reservation = await reserveWorkIdentities(database, {
    ownerProfileId: input.profileId,
    identities: input.identities,
    now,
  });
  if (reservation.status === 'ours') return { kind: 'create' };
  if (!reservation.releaseId) {
    return { kind: 'in_flight', ownerProfileId: reservation.ownerProfileId };
  }
  const decision = await decideForRelease(
    database,
    input.profileId,
    reservation.releaseId
  );
  const grant = decision
    ? await applyDecision(database, {
        releaseId: reservation.releaseId,
        granteeProfileId: input.profileId,
        decision,
        now,
      })
    : null;
  return {
    kind: 'shared',
    releaseId: reservation.releaseId,
    decision: decision?.kind ?? 'not_credited',
    grant,
  };
}

/**
 * "Request access?" from the faded row. Re-checks proof first, so an artist
 * who verified since the import is granted at once. Only `available` moves
 * to `pending`; a denied or revoked request stays the owner's decision.
 */
export async function requestWorkAccess(
  database: DbOrTransaction,
  input: {
    readonly granteeProfileId: string;
    readonly releaseId: string;
    readonly requestedByUserId: string;
    readonly now?: Date;
  }
): Promise<WorkAccessGrant | null> {
  const now = input.now ?? new Date();
  const decision = await decideForRelease(
    database,
    input.granteeProfileId,
    input.releaseId
  );
  if (
    !decision ||
    decision.kind === 'own' ||
    decision.kind === 'not_credited'
  ) {
    return null;
  }
  await applyDecision(database, {
    releaseId: input.releaseId,
    granteeProfileId: input.granteeProfileId,
    decision,
    now,
  });
  if (decision.kind === 'available') {
    await database
      .update(workAccessGrants)
      .set({
        status: 'pending',
        requestedByUserId: input.requestedByUserId,
        requestedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(workAccessGrants.releaseId, input.releaseId),
          eq(workAccessGrants.granteeProfileId, input.granteeProfileId),
          eq(workAccessGrants.status, 'available')
        )
      );
  }
  return getWorkAccessGrant(database, input.releaseId, input.granteeProfileId);
}

export type OwnerAccessDecision = 'approve' | 'deny' | 'revoke';

const OWNER_TRANSITIONS: Record<
  OwnerAccessDecision,
  { from: WorkAccessStatus; to: WorkAccessStatus }
> = {
  approve: { from: 'pending', to: 'granted' },
  deny: { from: 'pending', to: 'denied' },
  revoke: { from: 'granted', to: 'revoked' },
};

/**
 * Owner's decision on a request. One conditional UPDATE: it applies only when
 * the grant is on a release this profile owns and is in the expected state,
 * so a non-owner, a replay or a double-click changes nothing.
 */
export async function decideWorkAccessRequest(
  database: DbOrTransaction,
  input: {
    readonly grantId: string;
    readonly ownerProfileId: string;
    readonly decidedByUserId: string;
    readonly decision: OwnerAccessDecision;
    readonly now?: Date;
  }
): Promise<WorkAccessGrant | null> {
  const now = input.now ?? new Date();
  const transition = OWNER_TRANSITIONS[input.decision];
  const [row] = await database
    .update(workAccessGrants)
    .set({
      status: transition.to,
      ...(input.decision === 'approve'
        ? { source: 'owner_approved' as const }
        : {}),
      decidedByUserId: input.decidedByUserId,
      decidedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(workAccessGrants.id, input.grantId),
        eq(workAccessGrants.status, transition.from),
        inArray(
          workAccessGrants.releaseId,
          database
            .select({ id: discogReleases.id })
            .from(discogReleases)
            .where(eq(discogReleases.creatorProfileId, input.ownerProfileId))
        )
      )
    )
    .returning();
  return row ?? null;
}

/** The one access check every shared-work surface uses. */
export async function resolveWorkAccessRole(
  database: DbOrTransaction,
  input: { readonly profileId: string; readonly releaseId: string }
): Promise<WorkAccessRole | null> {
  const [release] = await database
    .select({ ownerProfileId: discogReleases.creatorProfileId })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.id, input.releaseId),
        isNull(discogReleases.deletedAt)
      )
    )
    .limit(1);
  if (!release) return null;
  if (release.ownerProfileId === input.profileId) return 'owner';
  const grant = await getWorkAccessGrant(
    database,
    input.releaseId,
    input.profileId
  );
  return grant?.status === 'granted' ? 'collaborator' : null;
}

export interface SharedWorkListItem {
  readonly grantId: string;
  readonly releaseId: string;
  readonly status: WorkAccessStatus;
  readonly title: string;
  readonly slug: string;
  readonly artworkUrl: string | null;
  readonly releaseDate: Date | null;
  readonly ownerHandle: string;
}

/**
 * Works shared with a profile, for its releases list: `available` and
 * `pending` render faded, `granted` renders as a shared release. Only the
 * fields a collaborator may read (COLLABORATOR_WORK_SCOPE.read).
 */
export async function listSharedWorksForProfile(
  database: DbOrTransaction,
  profileId: string
): Promise<SharedWorkListItem[]> {
  return database
    .select({
      grantId: workAccessGrants.id,
      releaseId: discogReleases.id,
      status: workAccessGrants.status,
      title: discogReleases.title,
      slug: discogReleases.slug,
      artworkUrl: discogReleases.artworkUrl,
      releaseDate: discogReleases.releaseDate,
      ownerHandle: creatorProfiles.usernameNormalized,
    })
    .from(workAccessGrants)
    .innerJoin(
      discogReleases,
      eq(workAccessGrants.releaseId, discogReleases.id)
    )
    .innerJoin(
      creatorProfiles,
      eq(discogReleases.creatorProfileId, creatorProfiles.id)
    )
    .where(
      and(
        eq(workAccessGrants.granteeProfileId, profileId),
        inArray(workAccessGrants.status, ['available', 'pending', 'granted']),
        isNull(discogReleases.deletedAt)
      )
    )
    .orderBy(asc(discogReleases.title));
}

export interface AccessRequestListItem {
  readonly grantId: string;
  readonly releaseId: string;
  readonly releaseTitle: string;
  readonly requesterHandle: string;
  readonly requesterName: string | null;
  readonly creditedAs: string;
  readonly requestedAt: Date | null;
}

/** Pending requests on works this profile owns, oldest first. */
export async function listPendingAccessRequestsForOwner(
  database: DbOrTransaction,
  ownerProfileId: string
): Promise<AccessRequestListItem[]> {
  return database
    .select({
      grantId: workAccessGrants.id,
      releaseId: discogReleases.id,
      releaseTitle: discogReleases.title,
      requesterHandle: creatorProfiles.usernameNormalized,
      requesterName: creatorProfiles.displayName,
      creditedAs: artists.name,
      requestedAt: workAccessGrants.requestedAt,
    })
    .from(workAccessGrants)
    .innerJoin(
      discogReleases,
      eq(workAccessGrants.releaseId, discogReleases.id)
    )
    .innerJoin(
      creatorProfiles,
      eq(workAccessGrants.granteeProfileId, creatorProfiles.id)
    )
    .innerJoin(artists, eq(workAccessGrants.artistId, artists.id))
    .where(
      and(
        eq(discogReleases.creatorProfileId, ownerProfileId),
        eq(workAccessGrants.status, 'pending')
      )
    )
    .orderBy(asc(workAccessGrants.requestedAt));
}
