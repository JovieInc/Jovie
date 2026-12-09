import { sql as drizzleSql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  PhotoApprovalMeta,
  PhotoVerdict,
} from '@/lib/mobile/photos/contract';
import { creatorProfiles } from './profiles';

export const libraryPhotos = pgTable(
  'library_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    editedSha256: text('edited_sha256').notNull(),
    metadata: jsonb('metadata').$type<PhotoApprovalMeta>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    uniqueIndex('library_photos_creator_edited_sha_unique').on(
      t.creatorProfileId,
      t.editedSha256
    ),
    check(
      'library_photos_edited_sha_check',
      drizzleSql`${t.editedSha256} ~ '^[0-9a-f]{64}$'`
    ),
  ]
).enableRLS();

export const libraryPhotoVerdicts = pgTable(
  'library_photo_verdicts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id').notNull(),
    clientAssetKey: text('client_asset_key').notNull(),
    verdict: text('verdict', { enum: ['keep', 'pass', 'undo'] }).notNull(),
    decidedAt: timestamp('decided_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    cull: jsonb('cull').$type<PhotoVerdict['cull']>().notNull(),
    edit: jsonb('edit').$type<PhotoVerdict['edit']>().notNull(),
    viewedOriginal: boolean('viewed_original').notNull(),
    dwellMs: integer('dwell_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    foreignKey({
      name: 'library_photo_verdicts_creator_fk',
      columns: [t.creatorProfileId],
      foreignColumns: [creatorProfiles.id],
    }).onDelete('cascade'),
    uniqueIndex('library_photo_verdicts_creator_event_unique').on(
      t.creatorProfileId,
      t.clientAssetKey,
      t.decidedAt
    ),
    check(
      'library_photo_verdicts_key_check',
      drizzleSql`${t.clientAssetKey} ~ '^[0-9a-f]{64}$'`
    ),
    check(
      'library_photo_verdicts_value_check',
      drizzleSql`${t.verdict} IN ('keep', 'pass', 'undo')`
    ),
    check('library_photo_verdicts_dwell_check', drizzleSql`${t.dwellMs} >= 0`),
  ]
).enableRLS();
