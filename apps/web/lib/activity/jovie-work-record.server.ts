import 'server-only';

import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  exists,
  inArray,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  approvalQueueEvents as events,
  approvalQueueItems as items,
} from '@/lib/db/schema/approval-queue';
import { users } from '@/lib/db/schema/auth';
import { workflowRuns } from '@/lib/db/schema/connectors';
import {
  type JovieWorkRecordRow,
  jovieWorkRecords as records,
} from '@/lib/db/schema/jovie-work-records';
import { profileActionApprovals } from '@/lib/db/schema/profile-approvals';
import {
  type JovieWorkPhase,
  mergeJovieWorkItems,
  phaseToStatusLabel,
} from './jovie-work-feed';
import {
  decideJovieWorkResult,
  JOVIE_WORK_RECORD_SOURCES,
  JOVIE_WORK_RESULTS,
  type JovieWorkApproval,
  type JovieWorkItemWithRecord,
  type JovieWorkRecordEntry,
  type JovieWorkRecordFeed,
  type JovieWorkRecordInput,
  type JovieWorkResult,
  jovieWorkRecordInputSchema,
} from './jovie-work-record';
import {
  type LoadJovieWorkFeedInput,
  loadJovieWorkFeed,
  RANGE_MS_MAP,
} from './load-jovie-work-feed';

const MAX_FEED_ITEMS = 50;

/**
 * Append one entry. A second entry for the same work item corrects the first,
 * which stays. Two writers racing on a revision: one fails on the unique index.
 */
export async function appendJovieWorkRecord(
  input: JovieWorkRecordInput
): Promise<JovieWorkRecordRow> {
  const entry = jovieWorkRecordInputSchema.parse(input);
  const [row] = await db
    .insert(records)
    .values({
      creatorProfileId: entry.creatorProfileId,
      workItemId: entry.workItemId,
      revision: drizzleSql`(SELECT COALESCE(MAX(r.revision), 0) + 1 FROM jovie_work_records r WHERE r.creator_profile_id = ${entry.creatorProfileId} AND r.work_item_id = ${entry.workItemId})`,
      title: entry.title,
      stepStatus: entry.stepStatus,
      why: entry.why,
      approvalItemId: entry.approvalItemId,
      before: entry.before,
      after: entry.after,
      measureDueAt: entry.measureDueAt ? new Date(entry.measureDueAt) : null,
      winProof: entry.winProof,
      result: decideJovieWorkResult(entry, new Date()),
    })
    .returning();
  if (!row) throw new Error('Jovie work record was not saved');
  return row;
}

/** A wait that ran out with no measurement is unknown, not still waiting. */
function currentResult(
  row: Pick<JovieWorkRecordRow, 'result' | 'measureDueAt'>,
  now: Date
): JovieWorkResult {
  return row.result === 'waiting' &&
    (!row.measureDueAt || row.measureDueAt <= now)
    ? 'cant_tell'
    : row.result;
}

/** Decisions from the queue's own closed events, for this artist only. */
async function loadApprovals(
  creatorProfileId: string,
  itemIds: readonly string[]
): Promise<ReadonlyMap<string, JovieWorkApproval>> {
  if (itemIds.length === 0) return new Map();
  const decidedBy = drizzleSql<string | null>`${events.payload}->>'decidedBy'`;
  const rows = await db
    .select({
      itemId: items.id,
      decision: drizzleSql<string | null>`${events.payload}->>'decision'`,
      decidedVia: drizzleSql<string | null>`${events.payload}->>'decidedVia'`,
      decidedBy,
      name: users.name,
      at: events.createdAt,
    })
    .from(events)
    .innerJoin(items, eq(items.id, events.itemId))
    .leftJoin(users, drizzleSql`${users.id}::text = ${decidedBy}`)
    .where(
      and(
        inArray(items.id, [...itemIds]),
        eq(items.workspace, 'customer'),
        eq(events.type, 'approval.item.closed'),
        drizzleSql`${events.payload}->>'state' = 'decided'`,
        or(
          and(
            eq(items.source, 'profile-approval'),
            exists(
              db
                .select({ id: profileActionApprovals.id })
                .from(profileActionApprovals)
                .where(
                  and(
                    eq(
                      profileActionApprovals.creatorProfileId,
                      creatorProfileId
                    ),
                    drizzleSql`${profileActionApprovals.id}::text = ${items.sourceRef}`
                  )
                )
            )
          ),
          and(
            eq(items.source, 'release-draft'),
            exists(
              db
                .select({ id: workflowRuns.id })
                .from(workflowRuns)
                .where(
                  and(
                    drizzleSql`${workflowRuns.userId}::text = ${items.recipientUserId}`,
                    drizzleSql`${workflowRuns.id}::text = ${items.payload}->>'runId'`,
                    drizzleSql`${workflowRuns.stepOutputs}->'designPartner'->>'creatorProfileId' = ${creatorProfileId}`
                  )
                )
            )
          )
        )
      )
    );

  const approvals = new Map<string, JovieWorkApproval>();
  for (const row of rows) {
    // A deadline default or a job closing the item is nobody saying yes.
    if (
      (row.decision !== 'approve' && row.decision !== 'reject') ||
      row.decidedVia === 'default' ||
      row.decidedBy?.startsWith('system:')
    ) {
      continue;
    }
    const status = row.decision === 'approve' ? 'approved' : 'declined';
    const verb = status === 'approved' ? 'Approved' : 'Declined';
    approvals.set(row.itemId, {
      status,
      by: row.decidedBy ? { userId: row.decidedBy, name: row.name } : null,
      at: row.at.toISOString(),
      label: row.name ? `${verb} by ${row.name}` : verb,
    });
  }
  return approvals;
}

function toEntry(
  row: JovieWorkRecordRow,
  approvals: ReadonlyMap<string, JovieWorkApproval>,
  now: Date
): JovieWorkRecordEntry {
  return {
    revision: row.revision,
    recordedAt: row.createdAt.toISOString(),
    stepStatus: row.stepStatus,
    why: row.why,
    approval: (row.approvalItemId && approvals.get(row.approvalItemId)) || {
      status: 'none',
      label: 'No approval on record',
    },
    before: row.before,
    after: row.after,
    measureDueAt: row.measureDueAt?.toISOString() ?? null,
    result: currentResult(row, now),
  };
}

/**
 * The Jovie Work feed with each item's record, and how every recorded piece of
 * work in range ended. Recorded work its source no longer returns still shows,
 * built from the record, so failed and blocked steps are never dropped.
 */
export async function loadJovieWorkRecordFeed(
  input: LoadJovieWorkFeedInput & { readonly result?: JovieWorkResult }
): Promise<JovieWorkRecordFeed> {
  const { creatorProfileId, limit, phase, range, result } = input;
  const now = new Date();
  const since = new Date(now.getTime() - RANGE_MS_MAP[range]);
  const [feed, latest] = await Promise.all([
    loadJovieWorkFeed({
      userId: input.userId,
      creatorProfileId,
      limit: MAX_FEED_ITEMS,
      range,
      phase,
    }),
    db
      .selectDistinctOn([records.workItemId], {
        workItemId: records.workItemId,
        title: records.title,
        stepStatus: records.stepStatus,
        result: records.result,
        measureDueAt: records.measureDueAt,
        createdAt: records.createdAt,
      })
      .from(records)
      .where(eq(records.creatorProfileId, creatorProfileId))
      .orderBy(records.workItemId, desc(records.revision)),
  ]);

  const feedById = new Map(feed.map(item => [item.id, item]));
  const current = latest
    .filter(row => row.createdAt >= since || feedById.has(row.workItemId))
    .map(row => ({ ...row, result: currentResult(row, now) }));
  const results = Object.fromEntries(
    JOVIE_WORK_RESULTS.map(key => [
      key,
      current.filter(row => row.result === key).length,
    ])
  ) as Record<JovieWorkResult, number>;

  const fromRecords = current
    .filter(row => !feedById.has(row.workItemId))
    .map((row): Omit<JovieWorkItemWithRecord, 'record'> => {
      const rowPhase: JovieWorkPhase =
        row.stepStatus === 'done' ? 'completed' : 'failed';
      const prefix = row.workItemId.split(
        ':'
      )[0] as keyof typeof JOVIE_WORK_RECORD_SOURCES;
      return {
        id: row.workItemId,
        source: JOVIE_WORK_RECORD_SOURCES[prefix],
        phase: rowPhase,
        title: row.title,
        description: '',
        icon: 'workflow',
        timestamp: row.createdAt.toISOString(),
        statusLabel:
          row.stepStatus === 'blocked'
            ? 'Blocked'
            : phaseToStatusLabel(rowPhase),
      };
    });
  const resultById = new Map(current.map(row => [row.workItemId, row.result]));
  const shown = mergeJovieWorkItems(
    [...feed, ...fromRecords].filter(
      item =>
        (!phase || item.phase === phase) &&
        (!result || resultById.get(item.id) === result)
    ),
    limit
  );

  const recordedIds = shown
    .map(item => item.id)
    .filter(id => resultById.has(id));
  const history = recordedIds.length
    ? await db
        .select()
        .from(records)
        .where(
          and(
            eq(records.creatorProfileId, creatorProfileId),
            inArray(records.workItemId, recordedIds)
          )
        )
        .orderBy(desc(records.revision))
    : [];
  const approvals = await loadApprovals(creatorProfileId, [
    ...new Set(history.flatMap(row => row.approvalItemId ?? [])),
  ]);

  return {
    results,
    items: shown.map(item => {
      const [newest, ...earlier] = history
        .filter(row => row.workItemId === item.id)
        .map(row => toEntry(row, approvals, now));
      return { ...item, record: newest ? { ...newest, earlier } : null };
    }),
  };
}
