import 'server-only';

import {
  and,
  count,
  desc,
  sql as drizzleSql,
  eq,
  ilike,
  or,
} from 'drizzle-orm';
import {
  CONTACT_LIFECYCLE_STAGES,
  type ContactLifecycleStage,
  isContactLifecycleStage,
} from '@/lib/contacts/lifecycle';
import { db, doesTableExist } from '@/lib/db';
import { contacts } from '@/lib/db/schema/contacts';

export interface ContactTagCount {
  tag: string;
  count: number;
}

export interface TaggedPerson {
  dedupeKey: string;
  stage: ContactLifecycleStage;
  displayName: string | null;
  email: string | null;
  handle: string | null;
  avatarUrl: string | null;
  purposeTags: string[];
  sourceTags: string[];
  segment: string;
  certifiedAt: Date | null;
  stageAt: Date | null;
  activityAt: Date | null;
  firstSeenAt: Date | null;
  userId: string | null;
  creatorProfileId: string | null;
  leadId: string | null;
  waitlistEntryId: string | null;
}

export interface GetTaggedPeopleParams {
  tag: string;
  page?: number;
  pageSize?: number;
  search?: string;
  stage?: string | null;
}

export interface GetTaggedPeopleResult {
  people: TaggedPerson[];
  total: number;
  metrics: Record<ContactLifecycleStage, number> & { total: number };
}

const hasTag = (tag: string) =>
  drizzleSql`(${tag} = any(${contacts.purposeTags}) or ${tag} = any(${contacts.sourceTags}))`;

function emptyMetrics(): GetTaggedPeopleResult['metrics'] {
  const metrics = { total: 0 } as GetTaggedPeopleResult['metrics'];
  for (const stage of CONTACT_LIFECYCLE_STAGES) metrics[stage] = 0;
  return metrics;
}

function searchCondition(search: string) {
  const needle = search.trim();
  if (!needle) return undefined;
  const pattern = `%${needle.replace(/[\\%_]/g, char => `\\${char}`)}%`;
  return or(
    ilike(contacts.displayName, pattern),
    ilike(contacts.emailNormalized, pattern),
    ilike(contacts.primaryHandle, pattern)
  );
}

/** Every purpose and source tag in the CRM with its people count, for the tag filter. */
export async function getContactTagCounts(): Promise<ContactTagCount[]> {
  if (!(await doesTableExist('contacts'))) return [];
  const tag = drizzleSql<string>`tag`;
  const rows = await db
    .select({ tag, count: count() })
    .from(
      drizzleSql`${contacts}, unnest(${contacts.purposeTags} || ${contacts.sourceTags}) as tag`
    )
    .groupBy(tag)
    .orderBy(tag);
  return rows.map(row => ({ tag: row.tag, count: Number(row.count) }));
}

/**
 * People carrying one purpose or source tag, read from `contacts` so network
 * people (investors, founders) appear here even though they never count as
 * customers. Read-only; activating anyone stays Tim's call.
 */
export async function getTaggedPeople(
  params: GetTaggedPeopleParams
): Promise<GetTaggedPeopleResult> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 50));
  const metrics = emptyMetrics();
  if (!(await doesTableExist('contacts')))
    return { people: [], total: 0, metrics };

  const tagged = hasTag(params.tag);
  const stageCounts = await db
    .select({ stage: contacts.stage, count: count() })
    .from(contacts)
    .where(tagged)
    .groupBy(contacts.stage);
  for (const row of stageCounts) {
    metrics[row.stage] = Number(row.count);
    metrics.total += Number(row.count);
  }

  const stage = isContactLifecycleStage(params.stage) ? params.stage : null;
  const where = and(
    tagged,
    stage ? eq(contacts.stage, stage) : undefined,
    searchCondition(params.search ?? '')
  );
  const [rows, [filtered]] = await Promise.all([
    db
      .select({
        dedupeKey: contacts.dedupeKey,
        stage: contacts.stage,
        displayName: contacts.displayName,
        email: contacts.emailNormalized,
        handle: contacts.primaryHandle,
        avatarUrl: contacts.avatarUrl,
        purposeTags: contacts.purposeTags,
        sourceTags: contacts.sourceTags,
        segment: contacts.segment,
        certifiedAt: contacts.certifiedAt,
        stageAt: contacts.stageEnteredAt,
        activityAt: contacts.lastActivityAt,
        firstSeenAt: contacts.firstSeenAt,
        userId: contacts.userId,
        creatorProfileId: contacts.creatorProfileId,
        leadId: contacts.leadId,
        waitlistEntryId: contacts.waitlistEntryId,
      })
      .from(contacts)
      .where(where)
      .orderBy(
        drizzleSql`${contacts.lastActivityAt} desc nulls last`,
        desc(contacts.createdAt)
      )
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ count: count() }).from(contacts).where(where),
  ]);
  return { people: rows, total: Number(filtered?.count ?? 0), metrics };
}
