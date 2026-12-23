import { sql as drizzleSql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { creatorProfiles } from './profiles';

/**
 * The artist's own rights check for one merch source (a release title or an
 * artist-owned asset). Concept review never certifies rights; a design built
 * from a source can go on sale only while an unrevoked check covers it.
 */
export const merchRightsChecks = pgTable(
  'merch_rights_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    /** Normalized `sourceType:sourceText` (or asset id) the check covers. */
    sourceKey: text('source_key').notNull(),
    sourceType: text('source_type').notNull(),
    sourceText: text('source_text').notNull(),
    provenanceTitle: text('provenance_title').notNull(),
    attestationVersion: text('attestation_version').notNull(),
    /** The exact words the artist confirmed, kept as the receipt. */
    attestationText: text('attestation_text').notNull(),
    confirmedByClerkUserId: text('confirmed_by_clerk_user_id').notNull(),
    confirmedAt: timestamp('confirmed_at').defaultNow().notNull(),
    revokedAt: timestamp('revoked_at'),
  },
  table => ({
    activeSourceUnique: uniqueIndex('merch_rights_checks_active_source_unique')
      .on(table.creatorProfileId, table.sourceKey)
      .where(drizzleSql`${table.revokedAt} IS NULL`),
  })
);

export const insertMerchRightsCheckSchema =
  createInsertSchema(merchRightsChecks);
export const selectMerchRightsCheckSchema =
  createSelectSchema(merchRightsChecks);
export type MerchRightsCheck = typeof merchRightsChecks.$inferSelect;
