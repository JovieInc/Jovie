import { sql as drizzleSql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { discogRecordings } from './content';
import { creatorProfiles } from './profiles';

/**
 * Third-party creator videos that a provider (Thematic first) reports using a
 * recording (JOV-17734). Videos are linked references, never copied media.
 *
 * A placement is unique per workspace + recording + platform + video ID, so
 * repeat imports upsert. View counts live in per-observation snapshots so
 * overlapping exports never sum; totals read the latest snapshot only.
 */

export const creatorVideoPlacementImports = pgTable(
  'creator_video_placement_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    sourceFormat: text('source_format').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    rowCount: integer('row_count').notNull(),
    importedRowCount: integer('imported_row_count').notNull(),
    unmatchedRowCount: integer('unmatched_row_count').notNull(),
    rejectedRowCount: integer('rejected_row_count').notNull(),
    /** App `users.id` of the authenticated importer. */
    importedByUserId: text('imported_by_user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => [
    index('creator_video_placement_imports_profile_idx').on(
      table.creatorProfileId,
      table.createdAt
    ),
    check(
      'creator_video_placement_imports_source_check',
      drizzleSql`${table.source} = 'thematic'`
    ),
    check(
      'creator_video_placement_imports_format_check',
      drizzleSql`${table.sourceFormat} = 'csv'`
    ),
  ]
).enableRLS();

export const creatorVideoPlacements = pgTable(
  'creator_video_placements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => discogRecordings.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    platformVideoId: text('platform_video_id').notNull(),
    /** Canonical URL rebuilt from the video ID, never the raw input URL. */
    videoUrl: text('video_url').notNull(),
    videoTitle: text('video_title'),
    channelId: text('channel_id'),
    channelName: text('channel_name'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    source: text('source').notNull(),
    sourceSongTitle: text('source_song_title').notNull(),
    availability: text('availability').notNull().default('available'),
    firstObservedAt: timestamp('first_observed_at', {
      withTimezone: true,
    }).notNull(),
    lastObservedAt: timestamp('last_observed_at', {
      withTimezone: true,
    }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => [
    uniqueIndex('creator_video_placements_identity_unique').on(
      table.creatorProfileId,
      table.recordingId,
      table.platform,
      table.platformVideoId
    ),
    index('creator_video_placements_recording_idx').on(
      table.creatorProfileId,
      table.recordingId
    ),
    check(
      'creator_video_placements_platform_check',
      drizzleSql`${table.platform} = 'youtube'`
    ),
    check(
      'creator_video_placements_availability_check',
      drizzleSql`${table.availability} IN ('available', 'unavailable')`
    ),
  ]
).enableRLS();

export const creatorVideoPlacementSnapshots = pgTable(
  'creator_video_placement_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    placementId: uuid('placement_id')
      .notNull()
      .references(() => creatorVideoPlacements.id, { onDelete: 'cascade' }),
    importId: uuid('import_id')
      .notNull()
      .references(() => creatorVideoPlacementImports.id, {
        onDelete: 'cascade',
      }),
    source: text('source').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    /** Provider-reported video views at observedAt; not streams or royalties. */
    viewCount: bigint('view_count', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => [
    uniqueIndex('creator_video_placement_snapshots_observation_unique').on(
      table.placementId,
      table.source,
      table.observedAt
    ),
    index('creator_video_placement_snapshots_profile_idx').on(
      table.creatorProfileId
    ),
    check(
      'creator_video_placement_snapshots_view_count_check',
      drizzleSql`${table.viewCount} IS NULL OR ${table.viewCount} >= 0`
    ),
  ]
).enableRLS();

export type CreatorVideoPlacement = typeof creatorVideoPlacements.$inferSelect;
export type CreatorVideoPlacementSnapshot =
  typeof creatorVideoPlacementSnapshots.$inferSelect;
export type CreatorVideoPlacementImport =
  typeof creatorVideoPlacementImports.$inferSelect;
