import 'server-only';

import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  inArray,
  isNull,
  lte,
  ne,
  or,
} from 'drizzle-orm';
import { type DbOrTransaction, db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  type ApprovalQueueItemRow,
  approvalQueueEvents,
  approvalQueueItems,
} from '@/lib/db/schema/approval-queue';
import { profileActionApprovals } from '@/lib/db/schema/profile-approvals';
import { getProfileTeamRole } from '@/lib/team/approvals';
import {
  APPROVAL_CONTRACT,
  type ApprovalDecidedVia,
  type ApprovalDecision,
} from './contract';
import { defaultApprovalItemType } from './item-types';
import { profileApprovalRevision } from './profile-approval';
import {
  type ApprovalDecisionAudit,
  type ApprovalQueueEvent,
  type ApprovalQueueIdentity,
  type ApprovalQueueStore,
  actionEvent,
  approvalQueueKey,
  closedEvent,
  openedEvent,
  type QueuedApproval,
} from './queue';

/** Queue writes are system work the caller has already authorized. */
const QUEUE_ACTOR = 'system:approval-queue';
const atomic = {
  actorId: QUEUE_ACTOR,
  system: true,
  retry: 'serialization',
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toQueued(row: ApprovalQueueItemRow): QueuedApproval {
  return {
    contract: APPROVAL_CONTRACT,
    id: row.id,
    recipientUserId: row.recipientUserId,
    workspace: row.workspace,
    itemType:
      row.itemType ??
      defaultApprovalItemType(row.workspace, row.source)?.id ??
      `${row.workspace}.${row.source}`,
    source: row.source,
    actor: row.actor ?? null,
    origin: row.origin ?? null,
    sourceRef: row.sourceRef,
    revision: row.revision,
    dedupeKey: row.dedupeKey,
    title: row.title,
    recommendation: row.recommendation,
    facts: row.facts,
    risk: row.risk,
    screenshotUrl: row.screenshotUrl,
    deepLink: row.deepLink,
    decisionDefault: row.decisionDefault ?? null,
    requestedSchema: row.requestedSchema ?? null,
    evidence: row.evidence,
    spend: row.spend ?? null,
    expiresAt: iso(row.expiresAt),
    traceparent: row.traceparent,
    state: row.state,
    createdAt: row.createdAt.toISOString(),
    decidedAt: iso(row.decidedAt),
    decision: row.decision,
    decidedVia: row.decidedVia,
    rank: row.rank,
    payload: row.payload,
    claimedBy: row.claimedBy,
    leaseExpiresAt: iso(row.leaseExpiresAt),
  };
}

function eventRow(event: ApprovalQueueEvent) {
  return {
    id: event.id,
    type: event.type,
    queueKey: event.queueKey,
    itemId: event.itemId,
    payload: { ...event.payload },
  };
}

function inQueue(identity: ApprovalQueueIdentity) {
  return and(
    eq(approvalQueueItems.workspace, identity.workspace),
    eq(approvalQueueItems.recipientUserId, identity.recipientUserId)
  );
}

/** Share the source transaction so the profile decision and queue event commit together. */
export async function closeProfileQueueItem(
  tx: DbOrTransaction,
  input: {
    actorUserId: string;
    approvalId: string;
    revision: string;
    decision: ApprovalDecision;
    via: ApprovalDecidedVia;
    decidedAt: Date;
    audit?: ApprovalDecisionAudit;
  }
) {
  const [row] = await tx
    .update(approvalQueueItems)
    .set({
      state: 'decided',
      decision: input.decision,
      decidedVia: input.via,
      decidedAt: input.decidedAt,
      updatedAt: input.decidedAt,
      claimedBy: null,
      leaseExpiresAt: null,
    })
    .where(
      and(
        eq(approvalQueueItems.workspace, 'customer'),
        eq(approvalQueueItems.recipientUserId, input.actorUserId),
        eq(approvalQueueItems.source, 'profile-approval'),
        eq(approvalQueueItems.sourceRef, input.approvalId),
        eq(approvalQueueItems.revision, input.revision),
        eq(approvalQueueItems.state, 'open')
      )
    )
    .returning();
  if (!row) return false;

  const item = toQueued(row);
  await tx
    .insert(approvalQueueEvents)
    .values([
      eventRow(closedEvent(item, input.audit ?? null)),
      eventRow(
        actionEvent(approvalQueueKey(item), item.id, item.id, input.decision)
      ),
    ]);
  return true;
}

/** Postgres-backed queue store; every guarded write is one statement. */
export const dbApprovalQueueStore: ApprovalQueueStore = {
  async get(id) {
    if (!UUID.test(id)) return null;
    const [row] = await db
      .select()
      .from(approvalQueueItems)
      .where(eq(approvalQueueItems.id, id))
      .limit(1);
    return row ? toQueued(row) : null;
  },

  async existingDedupeKeys(keys) {
    if (keys.length === 0) return new Set();
    const rows = await db
      .selectDistinct({ dedupeKey: approvalQueueItems.dedupeKey })
      .from(approvalQueueItems)
      .where(
        and(
          inArray(approvalQueueItems.dedupeKey, [...keys]),
          // An unanswered text may regain an audience after a zero count or outage.
          or(
            ne(approvalQueueItems.source, 'release-draft'),
            inArray(approvalQueueItems.state, ['open', 'decided'])
          )
        )
      );
    return new Set(rows.map(row => row.dedupeKey));
  },

  async findBySourceRef(identity, source, sourceRef) {
    const [row] = await db
      .select()
      .from(approvalQueueItems)
      .where(
        and(
          inQueue(identity),
          eq(approvalQueueItems.source, source),
          eq(approvalQueueItems.sourceRef, sourceRef)
        )
      )
      .orderBy(
        desc(drizzleSql`${approvalQueueItems.state} = 'open'`),
        desc(approvalQueueItems.createdAt)
      )
      .limit(1);
    return row ? toQueued(row) : null;
  },

  async listOpen(identity) {
    const rows = await db
      .select()
      .from(approvalQueueItems)
      .where(and(inQueue(identity), eq(approvalQueueItems.state, 'open')))
      .orderBy(
        asc(approvalQueueItems.rank),
        asc(approvalQueueItems.createdAt),
        asc(approvalQueueItems.id)
      );
    return rows.map(toQueued);
  },

  open(item, now) {
    const at = new Date(now);
    return runAtomicDbOperation(async tx => {
      if (item.source === 'profile-approval') {
        // Lock in the same order as a source decision. A producer snapshot
        // taken just before a legacy decision must never reopen that request.
        const [approval] = await tx
          .select()
          .from(profileActionApprovals)
          .where(eq(profileActionApprovals.id, item.sourceRef))
          .for('update');
        if (
          !approval ||
          approval.status !== 'pending' ||
          approval.expiresAt <= new Date() ||
          profileApprovalRevision(approval, item.recipientUserId) !==
            item.revision ||
          (
            await getProfileTeamRole(
              tx,
              approval.creatorProfileId,
              item.recipientUserId
            )
          ).role !== 'owner'
        )
          return { inserted: false, superseded: [] };
      }
      const superseded = await tx
        .update(approvalQueueItems)
        .set({
          state: 'superseded',
          decidedAt: at,
          claimedBy: null,
          leaseExpiresAt: null,
          updatedAt: at,
        })
        .where(
          and(
            inQueue(item),
            eq(approvalQueueItems.source, item.source),
            eq(approvalQueueItems.sourceRef, item.sourceRef),
            eq(approvalQueueItems.state, 'open'),
            drizzleSql`${approvalQueueItems.dedupeKey} <> ${item.dedupeKey}`
          )
        )
        .returning();
      const inserted = await tx
        .insert(approvalQueueItems)
        .values({
          id: item.id,
          contract: item.contract,
          recipientUserId: item.recipientUserId,
          workspace: item.workspace,
          itemType: item.itemType,
          source: item.source,
          actor: item.actor,
          origin: item.origin,
          sourceRef: item.sourceRef,
          revision: item.revision,
          dedupeKey: item.dedupeKey,
          title: item.title,
          recommendation: item.recommendation,
          facts: [...item.facts],
          risk: item.risk,
          screenshotUrl: item.screenshotUrl,
          deepLink: item.deepLink,
          decisionDefault: item.decisionDefault,
          requestedSchema: item.requestedSchema,
          evidence: [...item.evidence],
          spend: item.spend,
          expiresAt: item.expiresAt ? new Date(item.expiresAt) : null,
          traceparent: item.traceparent,
          state: 'open',
          payload: item.payload,
          rank: item.rank,
          createdAt: new Date(item.createdAt),
          updatedAt: at,
        })
        .onConflictDoNothing({
          target: approvalQueueItems.dedupeKey,
          where: drizzleSql`${approvalQueueItems.state} = 'open'`,
        })
        .returning({ id: approvalQueueItems.id });
      const closed = superseded.map(toQueued);
      const events = [
        ...closed.map(item => closedEvent(item)),
        ...(inserted.length === 1 ? [openedEvent(item)] : []),
      ];
      if (events.length > 0) {
        await tx
          .insert(approvalQueueEvents)
          .values(events.map(eventRow))
          .onConflictDoNothing({ target: approvalQueueEvents.id });
      }
      return { inserted: inserted.length === 1, superseded: closed };
    }, atomic);
  },

  close(id, close, events, guard) {
    if (!UUID.test(id)) return Promise.resolve(null);
    const at = new Date(close.decidedAt);
    // The lease check rides in the same conditional UPDATE as the open check,
    // so a claim that lands after the caller's read still blocks the close.
    const leaseFree = guard
      ? or(
          isNull(approvalQueueItems.claimedBy),
          isNull(approvalQueueItems.leaseExpiresAt),
          lte(approvalQueueItems.leaseExpiresAt, new Date(guard.now)),
          ...(guard.holder === null
            ? []
            : [eq(approvalQueueItems.claimedBy, guard.holder)])
        )
      : undefined;
    return runAtomicDbOperation(async tx => {
      const [row] = await tx
        .update(approvalQueueItems)
        .set({
          state: close.state,
          decision: close.decision,
          decidedVia: close.decidedVia,
          decidedAt: at,
          claimedBy: null,
          leaseExpiresAt: null,
          updatedAt: at,
        })
        .where(
          and(
            eq(approvalQueueItems.id, id),
            eq(approvalQueueItems.state, 'open'),
            leaseFree
          )
        )
        .returning();
      if (!row) return null;
      const item = toQueued(row);
      await tx
        .insert(approvalQueueEvents)
        .values(
          [closedEvent(item, close.audit ?? null), ...events].map(eventRow)
        )
        .onConflictDoNothing({ target: approvalQueueEvents.id });
      return item;
    }, atomic);
  },

  async claim(id, holder, now, until) {
    if (!UUID.test(id)) return null;
    const at = new Date(now);
    // One conditional UPDATE: Postgres re-checks the WHERE on the row a
    // concurrent claimer just wrote, so two sessions can't both win.
    const [row] = await db
      .update(approvalQueueItems)
      .set({
        claimedBy: holder,
        leaseExpiresAt: new Date(until),
        updatedAt: at,
      })
      .where(
        and(
          eq(approvalQueueItems.id, id),
          eq(approvalQueueItems.state, 'open'),
          or(
            isNull(approvalQueueItems.leaseExpiresAt),
            lte(approvalQueueItems.leaseExpiresAt, at),
            eq(approvalQueueItems.claimedBy, holder)
          )
        )
      )
      .returning();
    return row ? toQueued(row) : null;
  },

  async release(id, holder, now) {
    if (!UUID.test(id)) return false;
    const released = await db
      .update(approvalQueueItems)
      .set({ claimedBy: null, leaseExpiresAt: null, updatedAt: new Date(now) })
      .where(
        and(
          eq(approvalQueueItems.id, id),
          eq(approvalQueueItems.claimedBy, holder)
        )
      )
      .returning({ id: approvalQueueItems.id });
    return released.length === 1;
  },

  async releaseLapsedLeases(identity, now) {
    const at = new Date(now);
    const released = await db
      .update(approvalQueueItems)
      .set({ claimedBy: null, leaseExpiresAt: null, updatedAt: at })
      .where(
        and(
          inQueue(identity),
          eq(approvalQueueItems.state, 'open'),
          lte(approvalQueueItems.leaseExpiresAt, at)
        )
      )
      .returning({ id: approvalQueueItems.id });
    return released.length;
  },

  async appendEvents(events) {
    if (events.length === 0) return [];
    const inserted = await db
      .insert(approvalQueueEvents)
      .values(events.map(eventRow))
      .onConflictDoNothing({ target: approvalQueueEvents.id })
      .returning({ id: approvalQueueEvents.id });
    return inserted.map(row => row.id);
  },

  async takePendingActions(queueKey, now) {
    const taken = await db
      .update(approvalQueueEvents)
      .set({ refilledAt: new Date(now) })
      .where(
        and(
          eq(approvalQueueEvents.queueKey, queueKey),
          eq(approvalQueueEvents.type, 'ovie.queue.action'),
          isNull(approvalQueueEvents.refilledAt)
        )
      )
      .returning({ id: approvalQueueEvents.id });
    return taken.length;
  },
};
