/**
 * Types, events and the store interface for the approval queue
 * (`jovie.approval/v1`, JOV-16598). The queue itself is in `queue.ts`.
 */

import {
  type ApprovalAction,
  type ApprovalActor,
  type ApprovalContent,
  type ApprovalDecidedVia,
  type ApprovalDecision,
  type ApprovalDecisionDefault,
  type ApprovalEvidencePart,
  type ApprovalItem,
  type ApprovalOrigin,
  type ApprovalRequestedSchema,
  type ApprovalRisk,
  type ApprovalSource,
  type ApprovalSpend,
  type ApprovalState,
  type ApprovalWorkspace,
  approvalActionOf,
} from './contract';

export interface ApprovalQueueIdentity {
  readonly workspace: ApprovalWorkspace;
  readonly recipientUserId: string;
}

/** The founder seat: every `ov` ask waits on it. */
export const OVIE_FOUNDER_QUEUE: ApprovalQueueIdentity = {
  workspace: 'ov',
  recipientUserId: 'ov:founder',
};

export function approvalQueueKey(identity: ApprovalQueueIdentity): string {
  return `${identity.workspace}:${identity.recipientUserId}`;
}

/** One pending ask, as its producer reports it. */
export interface ProducedApproval {
  readonly sourceRef: string;
  readonly revision: string;
  readonly title: string;
  readonly recommendation: string;
  readonly facts: readonly string[];
  readonly risk: ApprovalRisk;
  readonly screenshotUrl: string | null;
  readonly decisionDefault: ApprovalDecisionDefault | null;
  /** Lower ranks come first in the head. */
  readonly rank: number;
  readonly createdAt: string;
  /** The source record the card face is projected from. */
  readonly payload: unknown;
  /** Registered type; the source's default type in the workspace when omitted. */
  readonly itemType?: string;
  readonly actor?: ApprovalActor | null;
  readonly origin?: ApprovalOrigin | null;
  readonly requestedSchema?: ApprovalRequestedSchema | null;
  readonly evidence?: readonly ApprovalEvidencePart[];
  readonly spend?: ApprovalSpend | null;
  readonly expiresAt?: string | null;
  readonly traceparent?: string | null;
}

export interface ApprovalProducerContext {
  readonly identity: ApprovalQueueIdentity;
  readonly now: Date;
}

/**
 * A source of asks. `produce` returns every ask the source has pending for
 * the queue: an open item it no longer reports is closed as `expired`.
 */
export interface ApprovalProducer {
  readonly source: ApprovalSource;
  readonly workspace: ApprovalWorkspace;
  /** Shown in the inbox when this source could not be read. */
  readonly unavailableIssue: string;
  produce(
    context: ApprovalProducerContext
  ): Promise<readonly ProducedApproval[]>;
}

/** A queue item: the contract item plus the queue's own fields. */
export interface QueuedApproval extends ApprovalItem {
  readonly rank: number;
  readonly payload: unknown;
  readonly claimedBy: string | null;
  readonly leaseExpiresAt: string | null;
}

export type ApprovalQueueEventType =
  | 'approval.item.opened'
  | 'approval.item.closed'
  | 'ovie.queue.action';

export interface ApprovalQueueEvent {
  /** Deterministic per fact, so a duplicate delivery inserts nothing. */
  readonly id: string;
  readonly type: ApprovalQueueEventType;
  readonly queueKey: string;
  readonly itemId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** Who answered and how, appended to the closed event (the audit trail). */
export interface ApprovalDecisionAudit {
  /** The authenticated user, or `system:<job>` for a time-based close. */
  readonly decidedBy: string;
  readonly content: ApprovalContent | null;
  /** Optional reason on a decline, relayed to the asker. */
  readonly note: string | null;
  readonly traceparent: string | null;
}

export interface ApprovalClose {
  readonly state: Exclude<ApprovalState, 'open'>;
  readonly decision: ApprovalDecision | null;
  readonly decidedVia: ApprovalDecidedVia | null;
  readonly decidedAt: string;
  readonly audit?: ApprovalDecisionAudit;
}

export function openedEvent(item: QueuedApproval): ApprovalQueueEvent {
  return {
    id: `approval.item.opened:${item.id}`,
    type: 'approval.item.opened',
    queueKey: approvalQueueKey(item),
    itemId: item.id,
    payload: {
      dedupeKey: item.dedupeKey,
      itemType: item.itemType,
      source: item.source,
      sourceRef: item.sourceRef,
      revision: item.revision,
      risk: item.risk,
      actor: item.actor,
      origin: item.origin,
      traceparent: item.traceparent,
    },
  };
}

/**
 * Closed = decided, superseded or expired; one per item. Carries the wire
 * answer (`action`) and, for a person's decision, who made it.
 */
export function closedEvent(
  item: QueuedApproval,
  audit: ApprovalDecisionAudit | null = null
): ApprovalQueueEvent {
  const action: ApprovalAction | null = approvalActionOf(item);
  return {
    id: `approval.item.closed:${item.id}`,
    type: 'approval.item.closed',
    queueKey: approvalQueueKey(item),
    itemId: item.id,
    payload: {
      dedupeKey: item.dedupeKey,
      state: item.state,
      decision: item.decision,
      action,
      decidedVia: item.decidedVia,
      decidedBy: audit?.decidedBy ?? null,
      content: audit?.content ?? null,
      note: audit?.note ?? null,
      traceparent: audit?.traceparent ?? item.traceparent,
    },
  };
}

/** One per (subject, decision): a replayed decision is the same event. */
export function actionEvent(
  queueKey: string,
  subject: string,
  itemId: string | null,
  decision: ApprovalDecision
): ApprovalQueueEvent {
  return {
    id: `ovie.queue.action:${subject}:${decision}`,
    type: 'ovie.queue.action',
    queueKey,
    itemId,
    payload: { subject, decision },
  };
}

/** Close only when the item is unleased, its lease lapsed, or `holder` holds it. */
export interface ApprovalCloseGuard {
  readonly holder: string | null;
  readonly now: string;
}

export interface RefillLease {
  readonly key: string;
  readonly owner: string;
}

export interface ApprovalQueueStore {
  get(id: string): Promise<QueuedApproval | null>;
  /** Dedupe keys that already have an item in any state. */
  existingDedupeKeys(keys: readonly string[]): Promise<ReadonlySet<string>>;
  /** The open item for a source ref, else its newest closed one. */
  findBySourceRef(
    identity: ApprovalQueueIdentity,
    source: ApprovalSource,
    sourceRef: string
  ): Promise<QueuedApproval | null>;
  /** Open items in head order: rank, then age. */
  listOpen(identity: ApprovalQueueIdentity): Promise<readonly QueuedApproval[]>;
  /**
   * In one transaction: supersede the open items of the same source ref,
   * insert `item` unless an open item holds its dedupe key, and append the
   * opened and closed events.
   */
  open(
    item: QueuedApproval,
    now: string,
    lease?: RefillLease
  ): Promise<{
    readonly inserted: boolean;
    readonly superseded: readonly QueuedApproval[];
  }>;
  /**
   * In one transaction: close the item only if it is still open, and append
   * its closed event plus `events`. Null when it was not open. With `guard`,
   * also only when no other session holds a live lease on it at `guard.now`
   * (the lease check is part of the same conditional write, not a prior read).
   */
  close(
    id: string,
    close: ApprovalClose,
    events: readonly ApprovalQueueEvent[],
    guard?: ApprovalCloseGuard,
    lease?: RefillLease
  ): Promise<QueuedApproval | null>;
  /**
   * One conditional write: the item is open and unleased, its lease lapsed,
   * or `holder` already holds it. Null when someone else holds it.
   */
  claim(
    id: string,
    holder: string,
    now: string,
    until: string
  ): Promise<QueuedApproval | null>;
  release(id: string, holder: string, now: string): Promise<boolean>;
  /** Clear lapsed leases so their items read as open again. */
  releaseLapsedLeases(
    identity: ApprovalQueueIdentity,
    now: string
  ): Promise<number>;
  /** Ids of the events actually inserted (duplicates are skipped). */
  appendEvents(events: readonly ApprovalQueueEvent[]): Promise<string[]>;
  /** Snapshot action ids without consuming them. Null means another owner. */
  claimRefill(lease: RefillLease, now: string): Promise<string[] | null>;
  /** Release and acknowledge only this snapshot. True if new work arrived. */
  finishRefill(
    lease: RefillLease,
    completed: string[] | null,
    now: string
  ): Promise<boolean>;
}

export interface ApprovalRefillResult {
  /** False when there was nothing to refill for (no pending action). */
  readonly ran: boolean;
  readonly opened: number;
  readonly closed: number;
  readonly issues: readonly string[];
  readonly failedSources: readonly ApprovalSource[];
}

export type ApprovalActionOutcome =
  | {
      readonly outcome: 'recorded';
      readonly item: QueuedApproval;
      readonly duplicate: boolean;
      readonly open: readonly QueuedApproval[];
    }
  | {
      readonly outcome: 'conflict' | 'claimed';
      readonly item: QueuedApproval;
      readonly open: readonly QueuedApproval[];
    }
  | { readonly outcome: 'not_queued'; readonly open: readonly QueuedApproval[] }
  | { readonly outcome: 'not_found' };

export const APPROVAL_LEASE_MS = { default: 120_000, max: 900_000 } as const;
