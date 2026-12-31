import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Playlist draft previews. Lifetime and column checks live in
 * `drizzle/migrations/0211_playlist_drafts.sql` (kept out of this module so
 * partial `drizzle-orm` mocks in unrelated unit tests can still import schema).
 */
export const playlistDrafts = pgTable('playlist_drafts', {
  id: uuid('id').primaryKey(),
  tokenDigest: text('token_digest').notNull().unique(),
  encryptedToken: text('encrypted_token').notNull(),
  playlistId: text('playlist_id').notNull(),
  title: text('title').notNull(),
  curator: text('curator').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
});
