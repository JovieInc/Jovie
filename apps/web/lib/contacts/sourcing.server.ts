import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import {
  prepareSourcedPeople,
  SOURCED_PEOPLE_BATCH_LIMIT,
  type SourcedPersonInput,
  type SourcedPersonRejection,
} from '@/lib/contacts/sourcing';
import { db } from '@/lib/db';
import { contacts } from '@/lib/db/schema/contacts';

export interface UpsertSourcedPeopleResult {
  created: number;
  updated: number;
  rejected: { index: number; reason: SourcedPersonRejection }[];
}

const unionTags = (
  column: typeof contacts.purposeTags | typeof contacts.sourceTags,
  excluded: string
) =>
  drizzleSql`array(select distinct tag from unnest(${column} || excluded.${drizzleSql.raw(excluded)}) as tag order by tag)`;

/**
 * Upsert each sourced person by dedupe key, then add purpose and source tags.
 * One statement per batch: re-running the same batch changes no person data, tags
 * only accumulate, and identity fields only fill blanks. A person becomes a
 * customer once any write tags them `customer`; otherwise an existing row
 * keeps its segment and a new row is `network`. Sends nothing to anyone.
 */
export async function upsertSourcedPeople(
  inputs: readonly SourcedPersonInput[]
): Promise<UpsertSourcedPeopleResult> {
  if (inputs.length > SOURCED_PEOPLE_BATCH_LIMIT) {
    throw new RangeError(
      `At most ${SOURCED_PEOPLE_BATCH_LIMIT} people per batch`
    );
  }
  const { people, rejected } = prepareSourcedPeople(inputs);
  if (!people.length) return { created: 0, updated: 0, rejected };

  const now = new Date();
  const rows = await db
    .insert(contacts)
    .values(
      people.map(person => ({
        dedupeKey: person.dedupeKey,
        displayName: person.displayName,
        emailNormalized: person.emailNormalized,
        primaryHandle: person.primaryHandle,
        purposeTags: person.purposeTags,
        sourceTags: person.sourceTags,
        segment: person.segment,
        firstSeenAt: now,
        lastActivityAt: person.lastInteractionAt,
      }))
    )
    .onConflictDoUpdate({
      target: contacts.dedupeKey,
      set: {
        displayName: drizzleSql`coalesce(${contacts.displayName}, excluded.display_name)`,
        emailNormalized: drizzleSql`coalesce(${contacts.emailNormalized}, excluded.email_normalized)`,
        primaryHandle: drizzleSql`coalesce(${contacts.primaryHandle}, excluded.primary_handle)`,
        purposeTags: unionTags(contacts.purposeTags, 'purpose_tags'),
        sourceTags: unionTags(contacts.sourceTags, 'source_tags'),
        segment: drizzleSql`case when 'customer' = any(excluded.purpose_tags) then 'customer' else ${contacts.segment} end`,
        lastActivityAt: drizzleSql`greatest(${contacts.lastActivityAt}, excluded.last_activity_at)`,
        updatedAt: now,
      },
    })
    .returning({ inserted: drizzleSql<boolean>`(xmax = 0)` });

  const created = rows.filter(row => row.inserted).length;
  return { created, updated: rows.length - created, rejected };
}
