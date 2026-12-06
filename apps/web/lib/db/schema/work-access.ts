import { sql as drizzleSql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { artists, discogReleases } from './content';
import { creatorProfiles } from './profiles';

/**
 * Shared works (Tim, 2026-12-05): a release exists on Jovie once, and every
 * credited artist can get access to it.
 *
 * `work_identity_claims` is the atomic part. Each external identity of a work
 * (UPC, Spotify album ID, Apple Music album ID) maps to one owner. An import
 * reserves the identity with `INSERT ... ON CONFLICT DO NOTHING` before it
 * creates a release row, so two imports of the same work at the same moment
 * cannot both create one: the loser reads the winner's reservation and takes
 * the shared-work path instead. `release_id` is set once the owner's release
 * row exists; a reservation that never got its release can be taken over
 * after `WORK_IDENTITY_RESERVATION_TTL_MS` (see lib/works/shared-works).
 *
 * `work_access_grants` gives a credited artist's profile access to a work it
 * does not own. Lifecycle:
 *   available ──(requester asks)──▶ pending ──(owner)──▶ granted | denied
 *   (verified credited artist at import) ──▶ granted
 *   granted ──(owner)──▶ revoked
 * What a grant exposes is fixed in `COLLABORATOR_WORK_SCOPE`
 * (lib/works/collaboration-policy.ts), never the owner's private data.
 */
export const WORK_IDENTITY_KINDS = [
  'upc',
  'spotify_album',
  'apple_music_album',
] as const;
export type WorkIdentityKind = (typeof WORK_IDENTITY_KINDS)[number];

export const workIdentityClaims = pgTable(
  'work_identity_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<WorkIdentityKind>().notNull(),
    value: text('value').notNull(),
    ownerProfileId: uuid('owner_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    releaseId: uuid('release_id').references(() => discogReleases.id, {
      onDelete: 'cascade',
    }),
    reservedAt: timestamp('reserved_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    boundAt: timestamp('bound_at', { withTimezone: true }),
  },
  table => ({
    kindValueUnique: uniqueIndex('work_identity_claims_kind_value_unique').on(
      table.kind,
      table.value
    ),
    releaseIdx: index('work_identity_claims_release_id_idx').on(
      table.releaseId
    ),
    kindCheck: check(
      'work_identity_claims_kind_check',
      drizzleSql`kind IN ('upc', 'spotify_album', 'apple_music_album')`
    ),
  })
);

export const WORK_ACCESS_STATUSES = [
  'available',
  'pending',
  'granted',
  'denied',
  'revoked',
] as const;
export type WorkAccessStatus = (typeof WORK_ACCESS_STATUSES)[number];

export const WORK_ACCESS_SOURCES = [
  'verified_credit',
  'owner_approved',
] as const;
export type WorkAccessSource = (typeof WORK_ACCESS_SOURCES)[number];

export const workAccessGrants = pgTable(
  'work_access_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => discogReleases.id, { onDelete: 'cascade' }),
    granteeProfileId: uuid('grantee_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    /** The credit that makes the grantee eligible. */
    artistId: uuid('artist_id')
      .notNull()
      .references(() => artists.id, { onDelete: 'cascade' }),
    status: text('status').$type<WorkAccessStatus>().notNull(),
    source: text('source').$type<WorkAccessSource>(),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => ({
    releaseGranteeUnique: uniqueIndex(
      'work_access_grants_release_grantee_unique'
    ).on(table.releaseId, table.granteeProfileId),
    granteeIdx: index('work_access_grants_grantee_idx').on(
      table.granteeProfileId,
      table.status
    ),
    statusCheck: check(
      'work_access_grants_status_check',
      drizzleSql`status IN ('available', 'pending', 'granted', 'denied', 'revoked')`
    ),
    sourceCheck: check(
      'work_access_grants_source_check',
      drizzleSql`source IS NULL OR source IN ('verified_credit', 'owner_approved')`
    ),
    grantedHasSource: check(
      'work_access_grants_granted_has_source',
      drizzleSql`status <> 'granted' OR source IS NOT NULL`
    ),
  })
);

export type WorkIdentityClaim = typeof workIdentityClaims.$inferSelect;
export type WorkAccessGrant = typeof workAccessGrants.$inferSelect;
export type NewWorkAccessGrant = typeof workAccessGrants.$inferInsert;
