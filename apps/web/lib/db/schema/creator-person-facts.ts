import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { PersonFactValue } from '@/lib/profile/person-facts/registry';
import { personFactVisibilityEnum } from './enums';
import { creatorProfiles } from './profiles';

export const creatorPersonFacts = pgTable(
  'creator_person_facts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    fieldKey: text('field_key').notNull(),
    value: jsonb('value').$type<PersonFactValue>().notNull(),
    visibility: personFactVisibilityEnum('visibility')
      .notNull()
      .default('private'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => [
    uniqueIndex('creator_person_facts_profile_field_idx').on(
      table.creatorProfileId,
      table.fieldKey
    ),
  ]
);
