/**
 * One durable approval queue (`jovie.approval/v1`, JOV-16598).
 *
 * Sources are producers: each reports the complete set of asks it has pending
 * for a queue, idempotent on (source, ref, revision). Any session works the
 * queue: read the head, claim an item with a short lease, record a decision.
 *
 * Action -> event -> refill, no polling: a recorded decision appends one
 * `ovie.queue.action` event and asks for a refill. The refill coalesces on
 * the queue's identity (`.claude/rules/event-driven.md`): a run consumes every
 * pending action event for the queue, and a request that arrives while a run
 * is in flight joins it and gets one more run. N actions in a burst cause
 * between 1 and N producer runs, never 0, and a duplicate delivery of the
 * same event inserts nothing and causes none. The daily maintenance cron runs
 * the same refill (forced) as the backstop for a missed event.
 *
 * Storage is behind `ApprovalQueueStore` (Postgres in `queue-store.server.ts`)
 * so this module stays pure and the evals run without a database.
 */

import {
  APPROVAL_CONTRACT,
  type ApprovalDecidedVia,
  type ApprovalDecision,
  type ApprovalDecisionDefault,
  type ApprovalItem,
  type ApprovalRisk,
  type ApprovalSource,
  type ApprovalState,
  type ApprovalWorkspace,
  approvalDedupeKey,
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

export interface ApprovalClose {
  readonly state: Exclude<ApprovalState, 'open'>;
  readonly decision: ApprovalDecision | null;
  readonly decidedVia: ApprovalDecidedVia | null;
  readonly decidedAt: string;
}

export function openedEvent(item: QueuedApproval): ApprovalQueueEvent {
  return {
    id: `approval.item.opened:${item.id}`,
    type: 'approval.item.opened',
    queueKey: approvalQueueKey(item),
    itemId: item.id,
    payload: {
      dedupeKey: item.dedupeKey,
      source: item.source,
      sourceRef: item.sourceRef,
      revision: item.revision,
      risk: item.risk,
    },
  };
}

/** Closed = decided, superseded or expired; one per item. */
export function closedEvent(item: QueuedApproval): ApprovalQueueEvent {
  return {
    id: `approval.item.closed:${item.id}`,
    type: 'approval.item.closed',
    queueKey: approvalQueueKey(item),
    itemId: item.id,
    payload: {
      dedupeKey: item.dedupeKey,
      state: item.state,
      decision: item.decision,
      decidedVia: item.decidedVia,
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
    now: string
  ): Promise<{
    readonly inserted: boolean;
    readonly superseded: readonly QueuedApproval[];
  }>;
  /**
   * In one transaction: close the item only if it is still open, and append
   * its closed event plus `events`. Null when it was not open.
   */
  close(
    id: string,
    close: ApprovalClose,
    events: readonly ApprovalQueueEvent[]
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
  /** Mark every pending action event of the queue consumed; their count. */
  takePendingActions(queueKey: string, now: string): Promise<number>;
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

const IDLE: ApprovalRefillResult = {
  ran: false,
  opened: 0,
  closed: 0,
  issues: [],
  failedSources: [],
};

function identityOf(item: QueuedApproval): ApprovalQueueIdentity {
  return { workspace: item.workspace, recipientUserId: item.recipientUserId };
}

function isLeasedByOther(
  item: QueuedApproval,
  holder: string | undefined,
  now: Date
): boolean {
  return (
    item.claimedBy !== null &&
    item.claimedBy !== holder &&
    item.leaseExpiresAt !== null &&
    Date.parse(item.leaseExpiresAt) > now.getTime()
  );
}

interface RefillRun {
  again: boolean;
  force: boolean;
  promise: Promise<ApprovalRefillResult>;
}

export function createApprovalQueue(options: {
  readonly store: ApprovalQueueStore;
  readonly producers: readonly ApprovalProducer[];
  readonly clock?: () => Date;
  readonly newId?: () => string;
}) {
  const { store, producers } = options;
  const clock = options.clock ?? (() => new Date());
  const newId = options.newId ?? (() => crypto.randomUUID());
  const running = new Map<string, RefillRun>();

  function queued(
    identity: ApprovalQueueIdentity,
    producer: ApprovalProducer,
    ask: ProducedApproval
  ): QueuedApproval {
    const id = newId();
    return {
      contract: APPROVAL_CONTRACT,
      id,
      recipientUserId: identity.recipientUserId,
      workspace: identity.workspace,
      source: producer.source,
      sourceRef: ask.sourceRef,
      revision: ask.revision,
      dedupeKey: approvalDedupeKey(
        producer.source,
        ask.sourceRef,
        ask.revision
      ),
      title: ask.title,
      recommendation: ask.recommendation,
      facts: ask.facts,
      risk: ask.risk,
      screenshotUrl: ask.screenshotUrl,
      deepLink: `/app/ov/inbox/${id}`,
      decisionDefault: ask.decisionDefault,
      state: 'open',
      createdAt: ask.createdAt,
      decidedAt: null,
      decision: null,
      decidedVia: null,
      rank: ask.rank,
      payload: ask.payload,
      claimedBy: null,
      leaseExpiresAt: null,
    };
  }

  /** Run every producer of the queue's workspace once and reconcile. */
  async function produceAll(
    identity: ApprovalQueueIdentity,
    now: Date
  ): Promise<ApprovalRefillResult> {
    const at = now.toISOString();
    const issues: string[] = [];
    const failedSources: ApprovalSource[] = [];
    let opened = 0;
    let closed = 0;
    const before = await store.listOpen(identity);
    for (const producer of producers) {
      if (producer.workspace !== identity.workspace) continue;
      let asks: readonly ProducedApproval[];
      try {
        asks = await producer.produce({ identity, now });
      } catch {
        // A source that can't be read keeps its open items as they are.
        issues.push(producer.unavailableIssue);
        failedSources.push(producer.source);
        continue;
      }
      const candidates = asks.map(ask => queued(identity, producer, ask));
      const existing = await store.existingDedupeKeys(
        candidates.map(item => item.dedupeKey)
      );
      for (const item of candidates) {
        if (existing.has(item.dedupeKey)) continue;
        const result = await store.open(item, at);
        if (result.inserted) opened += 1;
        closed += result.superseded.length;
      }
      const pending = new Set(asks.map(ask => ask.sourceRef));
      for (const item of before) {
        if (item.source !== producer.source || pending.has(item.sourceRef)) {
          continue;
        }
        const expired = await store.close(
          item.id,
          { state: 'expired', decision: null, decidedVia: null, decidedAt: at },
          []
        );
        if (expired) closed += 1;
      }
    }
    return { ran: true, opened, closed, issues, failedSources };
  }

  async function refillOnce(
    identity: ApprovalQueueIdentity,
    force: boolean
  ): Promise<ApprovalRefillResult> {
    const now = clock();
    const at = now.toISOString();
    const key = approvalQueueKey(identity);
    const taken = await store.takePendingActions(key, at);
    await store.releaseLapsedLeases(identity, at);
    if (!force && taken === 0) return IDLE;
    return produceAll(identity, now);
  }

  /**
   * Coalesced on the queue identity: a call while a run is in flight joins it
   * and the run repeats once more, so the caller sees a refill that started
   * after its own event. `force` runs the producers even with no pending
   * action (reads and the daily backstop).
   */
  function refill(
    identity: ApprovalQueueIdentity,
    { force = false }: { readonly force?: boolean } = {}
  ): Promise<ApprovalRefillResult> {
    const key = approvalQueueKey(identity);
    const current = running.get(key);
    if (current) {
      current.again = true;
      current.force = current.force || force;
      return current.promise;
    }
    const run: RefillRun = {
      again: false,
      force,
      promise: Promise.resolve(IDLE),
    };
    run.promise = (async () => {
      let result = IDLE;
      do {
        const forced = run.force;
        run.again = false;
        run.force = false;
        result = await refillOnce(identity, forced);
      } while (run.again);
      return result;
    })().finally(() => running.delete(key));
    running.set(key, run);
    return run.promise;
  }

  /** Append one action event; a duplicate delivery refills nothing. */
  async function deliverAction(
    identity: ApprovalQueueIdentity,
    event: ApprovalQueueEvent
  ): Promise<ApprovalRefillResult> {
    const inserted = await store.appendEvents([event]);
    return inserted.length === 0 ? IDLE : refill(identity);
  }

  function listOpen(identity: ApprovalQueueIdentity) {
    return store.listOpen(identity);
  }

  /** Open items `holder` may work: unleased, lapsed, or its own. */
  async function readHead(
    identity: ApprovalQueueIdentity,
    {
      holder,
      limit = 20,
    }: { readonly holder?: string; readonly limit?: number } = {}
  ): Promise<readonly QueuedApproval[]> {
    const now = clock();
    const open = await store.listOpen(identity);
    const available = open.filter(item => !isLeasedByOther(item, holder, now));
    return available.slice(0, limit);
  }

  /** A short lease on one item; null when another session holds it. */
  function claim(
    itemId: string,
    holder: string,
    leaseMs: number = APPROVAL_LEASE_MS.default
  ): Promise<QueuedApproval | null> {
    const now = clock();
    const ms = Math.min(Math.max(leaseMs, 1_000), APPROVAL_LEASE_MS.max);
    return store.claim(
      itemId,
      holder,
      now.toISOString(),
      new Date(now.getTime() + ms).toISOString()
    );
  }

  function release(itemId: string, holder: string): Promise<boolean> {
    return store.release(itemId, holder, clock().toISOString());
  }

  /**
   * Record a decision (contract invariant 4): the first one closes the item,
   * an identical replay returns the recorded one, a different one conflicts.
   * The response carries the queue after the refill, so no client polls.
   */
  async function recordAction(input: {
    readonly itemId: string;
    readonly decision: ApprovalDecision;
    readonly via: ApprovalDecidedVia;
    readonly holder?: string;
  }): Promise<ApprovalActionOutcome> {
    const now = clock();
    const item = await store.get(input.itemId);
    if (!item) return { outcome: 'not_found' };
    const identity = identityOf(item);
    if (item.state === 'open') {
      if (isLeasedByOther(item, input.holder, now)) {
        return { outcome: 'claimed', item, open: await listOpen(identity) };
      }
      const close: ApprovalClose = {
        state: 'decided',
        decision: input.decision,
        decidedVia: input.via,
        decidedAt: now.toISOString(),
      };
      const key = approvalQueueKey(identity);
      const decided = await store.close(item.id, close, [
        actionEvent(key, item.id, item.id, input.decision),
      ]);
      if (decided) {
        await refill(identity);
        return {
          outcome: 'recorded',
          item: decided,
          duplicate: false,
          open: await listOpen(identity),
        };
      }
    }
    // Closed before us (or a concurrent writer won): settle on what is stored.
    const settled = (await store.get(input.itemId)) ?? item;
    const open = await listOpen(identity);
    return settled.state === 'decided' && settled.decision === input.decision
      ? { outcome: 'recorded', item: settled, duplicate: true, open }
      : { outcome: 'conflict', item: settled, open };
  }

  /**
   * A decision recorded in the source itself (a Summer card decided through
   * its own route): close the queue item for that source ref, or, when the
   * queue never held it, still emit the action so the queue refills.
   */
  async function recordSourceAction(input: {
    readonly identity: ApprovalQueueIdentity;
    readonly source: ApprovalSource;
    readonly sourceRef: string;
    readonly decision: ApprovalDecision;
    readonly via: ApprovalDecidedVia;
  }): Promise<ApprovalActionOutcome> {
    const item = await store.findBySourceRef(
      input.identity,
      input.source,
      input.sourceRef
    );
    if (item) {
      return recordAction({
        itemId: item.id,
        decision: input.decision,
        via: input.via,
      });
    }
    const subject = `${input.source}:${input.sourceRef}`;
    const key = approvalQueueKey(input.identity);
    await deliverAction(
      input.identity,
      actionEvent(key, subject, null, input.decision)
    );
    return { outcome: 'not_queued', open: await listOpen(input.identity) };
  }

  return {
    refill,
    deliverAction,
    listOpen,
    readHead,
    claim,
    release,
    recordAction,
    recordSourceAction,
  };
}

export type ApprovalQueue = ReturnType<typeof createApprovalQueue>;
