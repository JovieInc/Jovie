import { sql as drizzleSql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  APPROVAL_CONTRACT,
  APPROVAL_RISKS,
  APPROVAL_SOURCES,
  type ApprovalActor,
  type ApprovalDecisionDefault,
  type ApprovalEvidencePart,
  type ApprovalOrigin,
  type ApprovalRequestedSchema,
  type ApprovalSpend,
} from '@/lib/approvals/contract';

/**
 * One durable approval queue (`jovie.approval/v1`, JOV-16598).
 *
 * Every row is one `ApprovalItem` plus the queue's own fields: who holds a
 * short claim on it (`claimedBy`, `leaseExpiresAt`), its rank and the source
 * payload the card face is projected from. A claim lives only in the lease
 * columns, so a lapsed lease leaves the item `open` with no extra write.
 *
 * Invariant 1 of the contract is the partial unique index: one `open` row per
 * `dedupeKey`. A new revision of the same source ref supersedes the old row.
 *
 * `recipientUserId` is text, not a foreign key: `ov` items go to the founder
 * seat (`ov:founder`), `customer` items to the creator's user id.
 *
 * The standards columns (JOV-17585) map the item to MCP elicitation and Tasks
 * and A2A at the edge: `itemType` (per-product registry; null on rows written
 * before it, read as the source's default type), `actor`, `origin`,
 * `requestedSchema`, typed `evidence`, AP2-shaped `spend`, `expiresAt` and
 * W3C `traceparent`.
 */
export const APPROVAL_QUEUE_WORKSPACES = ['ov', 'customer'] as const;
export const APPROVAL_QUEUE_STATES = [
  'open',
  'decided',
  'superseded',
  'expired',
] as const;
export const APPROVAL_QUEUE_DECISIONS = ['approve', 'reject'] as const;
export const APPROVAL_QUEUE_DECIDED_VIA = [
  'push',
  'app',
  'web',
  'default',
] as const;

type DecisionDefaultColumn = ApprovalDecisionDefault | null;

export const approvalQueueItems = pgTable(
  'approval_queue_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contract: text('contract').default(APPROVAL_CONTRACT).notNull(),
    recipientUserId: text('recipient_user_id').notNull(),
    workspace: text('workspace', {
      enum: APPROVAL_QUEUE_WORKSPACES,
    }).notNull(),
    itemType: text('item_type'),
    source: text('source', { enum: APPROVAL_SOURCES }).notNull(),
    actor: jsonb('actor').$type<ApprovalActor | null>(),
    origin: jsonb('origin').$type<ApprovalOrigin | null>(),
    sourceRef: text('source_ref').notNull(),
    revision: text('revision').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    title: text('title').notNull(),
    recommendation: text('recommendation').notNull(),
    facts: jsonb('facts')
      .$type<readonly string[]>()
      .default(drizzleSql`'[]'::jsonb`)
      .notNull(),
    risk: text('risk', { enum: APPROVAL_RISKS }).notNull(),
    screenshotUrl: text('screenshot_url'),
    deepLink: text('deep_link').notNull(),
    decisionDefault: jsonb('decision_default').$type<DecisionDefaultColumn>(),
    requestedSchema: jsonb(
      'requested_schema'
    ).$type<ApprovalRequestedSchema | null>(),
    evidence: jsonb('evidence')
      .$type<readonly ApprovalEvidencePart[]>()
      .default(drizzleSql`'[]'::jsonb`)
      .notNull(),
    spend: jsonb('spend').$type<ApprovalSpend | null>(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    traceparent: text('traceparent'),
    state: text('state', { enum: APPROVAL_QUEUE_STATES })
      .default('open')
      .notNull(),
    decision: text('decision', { enum: APPROVAL_QUEUE_DECISIONS }),
    decidedVia: text('decided_via', { enum: APPROVAL_QUEUE_DECIDED_VIA }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /** The source record the card face is projected from. */
    payload: jsonb('payload')
      .$type<unknown>()
      .default(drizzleSql`'{}'::jsonb`)
      .notNull(),
    /** Lower ranks come first in the head. */
    rank: integer('rank').default(0).notNull(),
    claimedBy: text('claimed_by'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => ({
    openDedupeUnique: uniqueIndex('approval_queue_items_open_dedupe_unique')
      .on(table.dedupeKey)
      .where(drizzleSql`state = 'open'`),
    dedupeIdx: index('approval_queue_items_dedupe_idx').on(table.dedupeKey),
    headIdx: index('approval_queue_items_head_idx')
      .on(table.workspace, table.recipientUserId, table.rank, table.createdAt)
      .where(drizzleSql`state = 'open'`),
    sourceRefIdx: index('approval_queue_items_source_ref_idx').on(
      table.source,
      table.sourceRef
    ),
  })
);

export type ApprovalQueueItemRow = typeof approvalQueueItems.$inferSelect;

export const APPROVAL_QUEUE_EVENT_TYPES = [
  'approval.item.opened',
  'approval.item.closed',
  'ovie.queue.action',
] as const;

/**
 * Append-only queue events. The id is deterministic per fact (one opened and
 * one closed event per item, one action event per item and decision), so a
 * duplicate delivery inserts nothing. `refilledAt` marks an action event as
 * consumed by exactly one refill run: the coalescing fence on the queue.
 */
export const approvalQueueEvents = pgTable(
  'approval_queue_events',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: APPROVAL_QUEUE_EVENT_TYPES }).notNull(),
    queueKey: text('queue_key').notNull(),
    itemId: uuid('item_id'),
    payload: jsonb('payload')
      .$type<Record<string, unknown>>()
      .default(drizzleSql`'{}'::jsonb`)
      .notNull(),
    refilledAt: timestamp('refilled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => ({
    pendingActionIdx: index('approval_queue_events_pending_action_idx')
      .on(table.queueKey, table.createdAt)
      .where(drizzleSql`type = 'ovie.queue.action' AND refilled_at IS NULL`),
    itemIdx: index('approval_queue_events_item_idx').on(table.itemId),
  })
);

export type ApprovalQueueEventRow = typeof approvalQueueEvents.$inferSelect;

/** One short-lived owner per inbox, including forced reads without events. */
export const approvalRefillLeases = pgTable('approval_refill_leases', {
  queueKey: text('queue_key').primaryKey(),
  owner: uuid('owner').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
