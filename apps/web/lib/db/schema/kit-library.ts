import { sql as drizzleSql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  KitBoardRevision,
  KitBoardState,
} from '@/lib/artboards/kit-board';
import {
  KIT_ELEMENT_TYPES,
  KIT_IMPORT_PURPOSES,
} from '../../kits/import-purpose';
import { users } from './auth';
import type { LibraryJsonPayload } from './library-content-graph';
import { assetVersions, versionStacks } from './library-version-stacks';
import { creatorProfiles } from './profiles';

/**
 * Kits, kit elements, kept shots and kit artboards as Work entities (JOV-17677).
 *
 * Kit elements and kept shots are library entities (`library_entity_type`
 * `kit_element` / `kept_shot`) whose files live in version stacks. A locked
 * element version is one immutable `asset_versions` row holding the element
 * manifest, mirrored here with its parsed manifest; it is never rewritten.
 * Make-canon appends vN+1. A kit pins exactly one locked version per element.
 * A kept shot records provenance and the exact element versions it used.
 * The artboard is an append-only revision log over one kit's collection.
 */

export const kitElementTypeEnum = pgEnum('kit_element_type', KIT_ELEMENT_TYPES);
export const kitImportPurposeEnum = pgEnum(
  'kit_import_purpose',
  KIT_IMPORT_PURPOSES
);
export const kitPurposeSourceEnum = pgEnum('kit_purpose_source', [
  'auto',
  'person',
]);

export const kits = pgTable(
  'kits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('kits_profile_id_unique').on(t.creatorProfileId, t.id),
    check(
      'kits_name_check',
      drizzleSql`char_length(${t.name}) BETWEEN 1 AND 120`
    ),
  ]
).enableRLS();

export const kitElements = pgTable(
  'kit_elements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    elementType: kitElementTypeEnum('element_type').notNull(),
    importPurpose: kitImportPurposeEnum('import_purpose').notNull(),
    purposeSource: kitPurposeSourceEnum('purpose_source')
      .notNull()
      .default('auto'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('kit_elements_profile_id_unique').on(t.creatorProfileId, t.id),
    check(
      'kit_elements_name_check',
      drizzleSql`char_length(${t.name}) BETWEEN 1 AND 120`
    ),
  ]
).enableRLS();

export const kitElementVersions = pgTable(
  'kit_element_versions',
  {
    assetVersionId: uuid('asset_version_id').primaryKey(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    elementId: uuid('element_id').notNull(),
    stackId: uuid('stack_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    manifest: jsonb('manifest').$type<LibraryJsonPayload>().notNull(),
    manifestSha256: text('manifest_sha256').notNull(),
    /** Kept shot this version was promoted from by make-canon, if any. */
    sourceKeptShotId: uuid('source_kept_shot_id'),
    lockedAt: timestamp('locked_at', { withTimezone: true }).notNull(),
    lockedBy: uuid('locked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('kit_element_versions_element_version_unique').on(
      t.elementId,
      t.versionNumber
    ),
    uniqueIndex('kit_element_versions_element_id_unique').on(
      t.elementId,
      t.assetVersionId
    ),
    index('kit_element_versions_profile_idx').on(
      t.creatorProfileId,
      t.elementId
    ),
    foreignKey({
      name: 'kit_element_versions_element_fk',
      columns: [t.creatorProfileId, t.elementId],
      foreignColumns: [kitElements.creatorProfileId, kitElements.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kit_element_versions_asset_fk',
      columns: [t.stackId, t.assetVersionId],
      foreignColumns: [assetVersions.stackId, assetVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kit_element_versions_stack_owner_fk',
      columns: [t.creatorProfileId, t.stackId],
      foreignColumns: [versionStacks.creatorProfileId, versionStacks.id],
    }).onDelete('cascade'),
    check(
      'kit_element_versions_version_check',
      drizzleSql`${t.versionNumber} > 0`
    ),
    check(
      'kit_element_versions_sha_check',
      drizzleSql`${t.manifestSha256} ~ '^[0-9a-f]{64}$'`
    ),
  ]
).enableRLS();

export const kitPins = pgTable(
  'kit_pins',
  {
    creatorProfileId: uuid('creator_profile_id').notNull(),
    kitId: uuid('kit_id').notNull(),
    elementId: uuid('element_id').notNull(),
    elementVersionId: uuid('element_version_id').notNull(),
    pinnedBy: uuid('pinned_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    pinnedAt: timestamp('pinned_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'kit_pins_pk', columns: [t.kitId, t.elementId] }),
    index('kit_pins_version_idx').on(t.elementVersionId),
    foreignKey({
      name: 'kit_pins_kit_fk',
      columns: [t.creatorProfileId, t.kitId],
      foreignColumns: [kits.creatorProfileId, kits.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kit_pins_version_same_element_fk',
      columns: [t.elementId, t.elementVersionId],
      foreignColumns: [
        kitElementVersions.elementId,
        kitElementVersions.assetVersionId,
      ],
    }).onDelete('cascade'),
  ]
).enableRLS();

export const keptShots = pgTable(
  'kept_shots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    kitId: uuid('kit_id').notNull(),
    stackId: uuid('stack_id').notNull(),
    assetVersionId: uuid('asset_version_id').notNull(),
    provenance: jsonb('provenance').$type<LibraryJsonPayload>().notNull(),
    keptBy: uuid('kept_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    keptAt: timestamp('kept_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('kept_shots_profile_id_unique').on(t.creatorProfileId, t.id),
    uniqueIndex('kept_shots_asset_version_unique').on(t.assetVersionId),
    index('kept_shots_kit_kept_idx').on(t.kitId, t.keptAt),
    foreignKey({
      name: 'kept_shots_kit_fk',
      columns: [t.creatorProfileId, t.kitId],
      foreignColumns: [kits.creatorProfileId, kits.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kept_shots_asset_fk',
      columns: [t.stackId, t.assetVersionId],
      foreignColumns: [assetVersions.stackId, assetVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kept_shots_stack_owner_fk',
      columns: [t.creatorProfileId, t.stackId],
      foreignColumns: [versionStacks.creatorProfileId, versionStacks.id],
    }).onDelete('cascade'),
  ]
).enableRLS();

export const keptShotKitVersions = pgTable(
  'kept_shot_kit_versions',
  {
    creatorProfileId: uuid('creator_profile_id').notNull(),
    keptShotId: uuid('kept_shot_id').notNull(),
    elementVersionId: uuid('element_version_id').notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({
      name: 'kept_shot_kit_versions_pk',
      columns: [t.keptShotId, t.elementVersionId],
    }),
    index('kept_shot_kit_versions_version_idx').on(t.elementVersionId),
    foreignKey({
      name: 'kept_shot_kit_versions_version_fk',
      columns: [t.elementVersionId],
      foreignColumns: [kitElementVersions.assetVersionId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'kept_shot_kit_versions_shot_fk',
      columns: [t.creatorProfileId, t.keptShotId],
      foreignColumns: [keptShots.creatorProfileId, keptShots.id],
    }).onDelete('cascade'),
  ]
).enableRLS();

export const kitArtboards = pgTable(
  'kit_artboards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    kitId: uuid('kit_id').notNull(),
    headRevision: integer('head_revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('kit_artboards_kit_unique').on(t.creatorProfileId, t.kitId),
    foreignKey({
      name: 'kit_artboards_kit_fk',
      columns: [t.creatorProfileId, t.kitId],
      foreignColumns: [kits.creatorProfileId, kits.id],
    }).onDelete('cascade'),
    check('kit_artboards_head_check', drizzleSql`${t.headRevision} > 0`),
  ]
).enableRLS();

type KitBoardRevisionOperation = NonNullable<KitBoardRevision['operation']>;

export const kitArtboardRevisions = pgTable(
  'kit_artboard_revisions',
  {
    artboardId: uuid('artboard_id')
      .notNull()
      .references(() => kitArtboards.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    parentRevision: integer('parent_revision'),
    restoredFrom: integer('restored_from'),
    operation: jsonb('operation').$type<KitBoardRevisionOperation>(),
    state: jsonb('state').$type<KitBoardState>().notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({
      name: 'kit_artboard_revisions_pk',
      columns: [t.artboardId, t.revision],
    }),
    check(
      'kit_artboard_revisions_revision_check',
      drizzleSql`${t.revision} > 0`
    ),
    check(
      'kit_artboard_revisions_parent_check',
      drizzleSql`(${t.revision} = 1 AND ${t.parentRevision} IS NULL) OR ${t.parentRevision} = ${t.revision} - 1`
    ),
  ]
).enableRLS();

export type Kit = typeof kits.$inferSelect;
export type KitElementRow = typeof kitElements.$inferSelect;
export type KitElementVersionRow = typeof kitElementVersions.$inferSelect;
export type KeptShotRow = typeof keptShots.$inferSelect;
export type KitArtboardRow = typeof kitArtboards.$inferSelect;
export type KitArtboardRevisionRow = typeof kitArtboardRevisions.$inferSelect;
