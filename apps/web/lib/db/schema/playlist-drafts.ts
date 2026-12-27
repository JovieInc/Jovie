import { sql as drizzleSql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const playlistDrafts = pgTable(
  'playlist_drafts',
  {
    id: uuid('id').primaryKey(),
    tokenDigest: text('token_digest').notNull().unique(),
    encryptedToken: text('encrypted_token').notNull(),
    playlistId: text('playlist_id').notNull(),
    title: text('title').notNull(),
    curator: text('curator').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true })
      .default(drizzleSql`now() + interval '1440 hours'`)
      .notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
  },
  t => [
    check(
      'playlist_draft_lifetime',
      drizzleSql`${t.expiresAt} = ${t.createdAt} + interval '1440 hours'`
    ),
    check(
      'playlist_draft_spotify_id',
      drizzleSql`${t.playlistId} ~ '^[a-zA-Z0-9]{22}$'`
    ),
    check(
      'playlist_draft_names',
      drizzleSql`char_length(${t.title}) between 1 and 240 and char_length(${t.curator}) between 1 and 120 and position('@' in ${t.title}) = 0 and position('@' in ${t.curator}) = 0`
    ),
  ]
).enableRLS();
