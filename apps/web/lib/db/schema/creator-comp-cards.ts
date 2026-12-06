import {
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql as drizzleSql } from 'drizzle-orm/sql';
import { creatorProfiles } from './profiles';

export const creatorCompCardSource = pgEnum('creator_comp_card_source', [
  'uploaded',
  'generated',
]);

/** The current comp card for a creator profile and role. */
export const creatorCompCards = pgTable(
  'creator_comp_cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    source: creatorCompCardSource('source').notNull(),
    fileUrl: text('file_url').notNull(),
    photoIds: uuid('photo_ids')
      .array()
      .notNull()
      .default(drizzleSql`'{}'::uuid[]`),
    version: integer('version').notNull().default(1),
  },
  table => [
    unique('creator_comp_cards_profile_role_unique').on(
      table.creatorProfileId,
      table.role
    ),
    check('creator_comp_cards_version_check', drizzleSql`${table.version} > 0`),
  ]
).enableRLS();
