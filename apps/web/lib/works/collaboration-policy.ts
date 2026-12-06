/**
 * Shared works: who gets access to a work they don't own, and what that
 * access exposes. Pure module, no I/O; persistence is in
 * `shared-works.server.ts`.
 *
 * Tim, 2026-12-05: a release exists on Jovie once. When a second credited
 * artist brings the same release, they see it as "already on Jovie" and can
 * request access. The owner approves, or access is automatic when the
 * requester is verified as that credited artist. Access covers only what an
 * artist on the work should have (the work, its links, its insights), never
 * the owner's private data.
 *
 * Linkfire (public pages, 2026-12-05) grants access by workspace invite and
 * role, not by credit. Jovie derives eligibility from the structured credit
 * itself, so no invite is needed when the credit plus proof already says it.
 */
import {
  type ClaimVerificationRecord,
  currentProofEvidence,
  proofStrength,
} from '@/lib/claim/claim-verification';
import type { ArtistRole } from '@/lib/db/schema/content';
import { PUBLIC_ARTIST_COLLABORATOR_ROLES } from '@/lib/discography/artist-credit-policy';

/** Credits that make an artist "on the work". Producers etc. are a later slice. */
export const SHARED_WORK_ELIGIBLE_ROLES: readonly ArtistRole[] =
  PUBLIC_ARTIST_COLLABORATOR_ROLES;

export interface WorkCreditForAccess {
  readonly artistId: string;
  readonly role: ArtistRole;
  readonly spotifyId: string | null;
  /** Profile the registry artist is bound to (self-serve binding, unverified). */
  readonly creatorProfileId: string | null;
}

export interface WorkAccessRequester {
  readonly profileId: string;
  /**
   * Spotify artist ID the requester proved they are (claim verification
   * `verified` with real proof). Null when unproven: a self-serve Spotify
   * pick is not proof, since anyone can pick any artist below the reach bar.
   */
  readonly verifiedSpotifyArtistId: string | null;
}

export type SharedWorkDecision =
  /** Requester owns the work already. */
  | { readonly kind: 'own' }
  /** Verified credited artist: access now, no owner step. */
  | {
      readonly kind: 'grant';
      readonly artistId: string;
      readonly source: 'verified_credit';
    }
  /** Credited but unproven: shown faded, "Request access?" goes to the owner. */
  | { readonly kind: 'available'; readonly artistId: string }
  /** Not credited on the work: it stays the owner's, nothing is offered. */
  | { readonly kind: 'not_credited' };

export function decideSharedWorkAccess(input: {
  readonly ownerProfileId: string;
  readonly requester: WorkAccessRequester;
  readonly credits: readonly WorkCreditForAccess[];
}): SharedWorkDecision {
  const { ownerProfileId, requester } = input;
  if (ownerProfileId === requester.profileId) return { kind: 'own' };

  const eligible = input.credits.filter(credit =>
    SHARED_WORK_ELIGIBLE_ROLES.includes(credit.role)
  );

  const verifiedId = requester.verifiedSpotifyArtistId;
  if (verifiedId) {
    const verifiedCredit = eligible.find(
      credit => credit.spotifyId !== null && credit.spotifyId === verifiedId
    );
    if (verifiedCredit) {
      return {
        kind: 'grant',
        artistId: verifiedCredit.artistId,
        source: 'verified_credit',
      };
    }
  }

  const boundCredit = eligible.find(
    credit => credit.creatorProfileId === requester.profileId
  );
  if (boundCredit) return { kind: 'available', artistId: boundCredit.artistId };

  return { kind: 'not_credited' };
}

/**
 * The Spotify artist ID a profile has proven, or null. `verified` with any
 * non-legacy proof counts; pending, rejected, disputed, taken-down and
 * grandfathered-without-proof records do not.
 */
export function verifiedSpotifyArtistIdFromRecord(
  record: ClaimVerificationRecord | null
): string | null {
  if (!record || record.status !== 'verified') return null;
  if (proofStrength(currentProofEvidence(record)) === 'legacy') return null;
  return record.spotifyArtistId || null;
}

/** Access a profile has to one work. */
export type WorkAccessRole = 'owner' | 'collaborator';

/**
 * Everything a collaborator grant may touch. Anything not listed here is the
 * owner's alone. `never` is explicit so a new surface has to choose a side,
 * and the evals fail when a data class appears in both.
 */
export const COLLABORATOR_WORK_SCOPE = {
  read: [
    'release_metadata',
    'tracks',
    'credits',
    'artwork',
    'provider_links',
    'smart_link',
    'release_insights_aggregate',
  ],
  write: [] as readonly string[],
  share: ['smart_link'],
  never: [
    'audience_members',
    'fan_contacts',
    'fan_emails',
    'owner_contacts',
    'revenue',
    'royalties',
    'payouts',
    'owner_notes',
    'owner_drafts',
    'owner_tasks',
    'release_email_sends',
    'pixel_configs',
    'owner_settings',
    'other_releases',
  ],
} as const;

export type WorkDataClass =
  | (typeof COLLABORATOR_WORK_SCOPE.read)[number]
  | (typeof COLLABORATOR_WORK_SCOPE.never)[number];

export type WorkAction = 'read' | 'write' | 'share';

/**
 * Single gate every shared-work surface asks. Owners can do everything to
 * their own work; collaborators only what `COLLABORATOR_WORK_SCOPE` lists;
 * no role means nothing.
 */
export function canAccessWorkData(
  role: WorkAccessRole | null,
  action: WorkAction,
  dataClass: WorkDataClass
): boolean {
  if (role === 'owner') return true;
  if (role !== 'collaborator') return false;
  const allowed: readonly string[] = COLLABORATOR_WORK_SCOPE[action];
  return allowed.includes(dataClass);
}
