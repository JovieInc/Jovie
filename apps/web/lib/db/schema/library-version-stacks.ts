import { sql as drizzleSql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  type PgTableExtraConfigValue,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createSelectSchema } from 'drizzle-zod';
import { users } from './auth';
import { discogReleases } from './content';
import {
  type LibraryJsonPayload,
  libraryEntityTypeEnum,
} from './library-content-graph';
import { creatorProfiles } from './profiles';

/**
 * Version stacks for Work (JOV-9226).
 *
 * A stack is the ordered file history of ONE work entity, addressed with the
 * content-graph convention (`library_entity_type` + text id) instead of a
 * parallel asset registry. A stack holds mixed types, so a master plus its
 * stems form one set: stems point at the version they were bounced from.
 *
 * Bytes are immutable. Each `asset_versions` row binds exactly one Blob
 * storage key and its checksum; replacing a file appends vN+1 and never
 * rewrites a row (enforced by `asset_version_immutable_guard`). "Mark as
 * master" is the only mutable state and lives on the stack, scoped to a
 * release, so one stack has at most one master by construction. Every master
 * change writes an `asset_version_events` row from the database itself.
 *
 * Works without a stack keep reading the legacy URL columns
 * (`discog_releases.artwork_url`, `discog_recordings.audio_url`/`preview_url`)
 * as an implicit v1; the migration never backfills or touches those rows.
 */
export const ASSET_VERSION_ROLES = [
  'master',
  'mix',
  'stem',
  'instrumental',
  'acapella',
  'edit',
  'artwork',
  'video',
  'document',
  'other',
] as const;

export const ASSET_VERSION_ORIGINS = [
  'recorded',
  'generated',
  'reference',
] as const;

/** Work entity types a stack may attach to (subset of library_entity_type). */
export const VERSION_STACK_WORK_TYPES = ['release', 'recording'] as const;

export const assetVersionRoleEnum = pgEnum(
  'asset_version_role',
  ASSET_VERSION_ROLES
);

export const assetVersionOriginEnum = pgEnum(
  'asset_version_origin',
  ASSET_VERSION_ORIGINS
);

export const assetVersionEventTypeEnum = pgEnum('asset_version_event_type', [
  'master_marked',
]);

export const versionStacks = pgTable(
  'version_stacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    workType: libraryEntityTypeEnum('work_type').notNull(),
    workId: text('work_id').notNull(),
    /** Release-scoped master pointer; same-stack enforced by composite FK. */
    masterVersionId: uuid('master_version_id'),
    masterReleaseId: uuid('master_release_id').references(
      () => discogReleases.id,
      { onDelete: 'set null' }
    ),
    masterMarkedBy: uuid('master_marked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    masterMarkedAt: timestamp('master_marked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('version_stacks_work_unique').on(
      t.creatorProfileId,
      t.workType,
      t.workId
    ),
    uniqueIndex('version_stacks_profile_id_unique').on(
      t.creatorProfileId,
      t.id
    ),
    foreignKey({
      name: 'version_stacks_master_version_fk',
      columns: [t.id, t.masterVersionId],
      foreignColumns: [assetVersions.stackId, assetVersions.id],
    }),
    check(
      'version_stacks_work_type_check',
      drizzleSql`${t.workType}::text IN ('release', 'recording', 'photo', 'kit_element', 'kept_shot')`
    ),
    check(
      'version_stacks_master_scope_check',
      drizzleSql`${t.masterVersionId} IS NULL OR (${t.masterMarkedAt} IS NOT NULL)`
    ),
  ]
).enableRLS();

export const assetVersions = pgTable(
  'asset_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    stackId: uuid('stack_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    role: assetVersionRoleEnum('role').notNull(),
    stemLabel: text('stem_label'),
    parentVersionId: uuid('parent_version_id'),
    origin: assetVersionOriginEnum('origin').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    storageUrl: text('storage_url').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    durationMs: integer('duration_ms'),
    loudnessLufs: numeric('loudness_lufs', { precision: 5, scale: 2 }),
    peaksRef: text('peaks_ref'),
    consentEvidence: jsonb('consent_evidence').$type<LibraryJsonPayload>(),
    licenseEvidence: jsonb('license_evidence').$type<LibraryJsonPayload>(),
    authorUserId: uuid('author_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('asset_versions_stack_version_unique').on(
      t.stackId,
      t.versionNumber
    ),
    uniqueIndex('asset_versions_stack_id_unique').on(t.stackId, t.id),
    uniqueIndex('asset_versions_storage_key_unique').on(t.storageKey),
    index('asset_versions_stack_parent_idx').on(t.stackId, t.parentVersionId),
    index('asset_versions_stack_checksum_idx').on(t.stackId, t.checksumSha256),
    index('asset_versions_profile_created_idx').on(
      t.creatorProfileId,
      t.createdAt
    ),
    foreignKey({
      name: 'asset_versions_stack_owner_fk',
      columns: [t.creatorProfileId, t.stackId],
      foreignColumns: [versionStacks.creatorProfileId, versionStacks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'asset_versions_parent_same_stack_fk',
      columns: [t.stackId, t.parentVersionId],
      foreignColumns: [t.stackId, t.id],
    }).onDelete('cascade'),
    check('asset_versions_version_check', drizzleSql`${t.versionNumber} > 0`),
    check(
      'asset_versions_checksum_check',
      drizzleSql`${t.checksumSha256} ~ '^[0-9a-f]{64}$'`
    ),
    check('asset_versions_size_check', drizzleSql`${t.sizeBytes} > 0`),
    check(
      'asset_versions_duration_check',
      drizzleSql`${t.durationMs} IS NULL OR ${t.durationMs} > 0`
    ),
    check(
      'asset_versions_stem_label_check',
      drizzleSql`(${t.role} = 'stem') = (${t.stemLabel} IS NOT NULL) AND (${t.stemLabel} IS NULL OR char_length(${t.stemLabel}) BETWEEN 1 AND 64)`
    ),
    check(
      'asset_versions_parent_check',
      drizzleSql`${t.parentVersionId} IS NULL OR ${t.parentVersionId} <> ${t.id}`
    ),
  ]
).enableRLS();

/** Append-only audit for master changes, written by a database trigger. */
export const assetVersionEvents = pgTable(
  'asset_version_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    stackId: uuid('stack_id').notNull(),
    versionId: uuid('version_id'),
    eventType: assetVersionEventTypeEnum('event_type').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    payload: jsonb('payload').$type<LibraryJsonPayload>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    index('asset_version_events_stack_created_idx').on(t.stackId, t.createdAt),
    foreignKey({
      name: 'asset_version_events_stack_owner_fk',
      columns: [t.creatorProfileId, t.stackId],
      foreignColumns: [versionStacks.creatorProfileId, versionStacks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'asset_version_events_version_same_stack_fk',
      columns: [t.stackId, t.versionId],
      foreignColumns: [assetVersions.stackId, assetVersions.id],
    }).onDelete('cascade'),
  ]
).enableRLS();

export const selectVersionStackSchema = createSelectSchema(versionStacks);
export const selectAssetVersionSchema = createSelectSchema(assetVersions);

export type VersionStack = typeof versionStacks.$inferSelect;
export type NewVersionStack = typeof versionStacks.$inferInsert;
export type AssetVersion = typeof assetVersions.$inferSelect;
export type NewAssetVersion = typeof assetVersions.$inferInsert;
export type AssetVersionEvent = typeof assetVersionEvents.$inferSelect;
export type AssetVersionRole = (typeof ASSET_VERSION_ROLES)[number];
export type AssetVersionOrigin = (typeof ASSET_VERSION_ORIGINS)[number];
export type VersionStackWorkType = (typeof VERSION_STACK_WORK_TYPES)[number];
