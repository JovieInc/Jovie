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
 * same event inserts nothing and causes none. Every Inbox read runs the same
 * refill (forced), which is the backstop for a missed event.
 *
 * Storage is behind `ApprovalQueueStore` (Postgres in `queue-store.server.ts`)
 * so this module stays pure and the evals run without a database.
 */

import {
  APPROVAL_CONTRACT,
  type ApprovalDecidedVia,
  type ApprovalDecision,
  type ApprovalSource,
  approvalDedupeKey,
  isDecisionDefaultAllowed,
  isTraceparent,
} from './contract';
import { approvalItemType, defaultApprovalItemType } from './item-types';
import {
  APPROVAL_LEASE_MS,
  type ApprovalActionOutcome,
  type ApprovalClose,
  type ApprovalDecisionAudit,
  type ApprovalProducer,
  type ApprovalQueueEvent,
  type ApprovalQueueIdentity,
  type ApprovalQueueStore,
  type ApprovalRefillResult,
  actionEvent,
  approvalQueueKey,
  type ProducedApproval,
  type QueuedApproval,
} from './queue-types';

export * from './queue-types';

const IDLE: ApprovalRefillResult = {
  ran: false,
  opened: 0,
  closed: 0,
  issues: [],
  failedSources: [],
};

/** Longest opaque MRTR `requestState` the queue stores and echoes back. */
export const APPROVAL_REQUEST_STATE_MAX = 4096;

/** Time-based closes are recorded as system work. */
export const APPROVAL_EXPIRY_ACTOR = 'system:approval-expiry';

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

  /**
   * The queue item for an ask, or an issue when the ask can't be held as
   * sent: an unregistered item type is refused, and a guarded approve
   * default is dropped (the item still opens, with no silent yes).
   */
  function queued(
    identity: ApprovalQueueIdentity,
    producer: ApprovalProducer,
    ask: ProducedApproval
  ): { readonly item: QueuedApproval | null; readonly issue: string | null } {
    const type = ask.itemType
      ? approvalItemType(ask.itemType, identity.workspace, producer.source)
      : defaultApprovalItemType(identity.workspace, producer.source);
    if (!type) {
      return {
        item: null,
        issue: `${producer.source} sent an item type the ${identity.workspace} inbox does not register.`,
      };
    }
    const origin = ask.origin ?? null;
    if (
      origin?.requestState &&
      origin.requestState.length > APPROVAL_REQUEST_STATE_MAX
    ) {
      return {
        item: null,
        issue: `${producer.source} sent a request state longer than the inbox stores.`,
      };
    }
    const defaultAllowed = isDecisionDefaultAllowed(
      ask.risk,
      ask.decisionDefault
    );
    const traceparent =
      ask.traceparent && isTraceparent(ask.traceparent)
        ? ask.traceparent
        : null;
    const id = newId();
    return {
      issue: defaultAllowed
        ? null
        : `${producer.source} asked to approve a guarded item by default; it waits for an explicit answer.`,
      item: {
        contract: APPROVAL_CONTRACT,
        id,
        recipientUserId: identity.recipientUserId,
        workspace: identity.workspace,
        itemType: type.id,
        source: producer.source,
        actor: ask.actor ?? null,
        origin,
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
        deepLink:
          identity.workspace === 'customer'
            ? `/app/inbox/${id}`
            : `/app/ov/inbox/${id}`,
        decisionDefault: defaultAllowed ? ask.decisionDefault : null,
        requestedSchema: ask.requestedSchema ?? null,
        evidence: ask.evidence ?? [],
        spend: ask.spend ?? null,
        expiresAt: ask.expiresAt ?? null,
        traceparent,
        state: 'open',
        createdAt: ask.createdAt,
        decidedAt: null,
        decision: null,
        decidedVia: null,
        rank: ask.rank,
        payload: ask.payload,
        claimedBy: null,
        leaseExpiresAt: null,
      },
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
    const listed = await store.listOpen(identity);
    // An ask past its expiry closes as `expired` (answer `cancel`) with an
    // audit line, so nothing waits silently (charter guard: lost items 0).
    const before: QueuedApproval[] = [];
    for (const item of listed) {
      if (!item.expiresAt || Date.parse(item.expiresAt) > now.getTime()) {
        before.push(item);
        continue;
      }
      const expired = await store.close(
        item.id,
        {
          state: 'expired',
          decision: null,
          decidedVia: null,
          decidedAt: at,
          audit: {
            decidedBy: APPROVAL_EXPIRY_ACTOR,
            content: null,
            note: null,
            traceparent: null,
          },
        },
        []
      );
      if (expired) closed += 1;
    }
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
      const candidates: QueuedApproval[] = [];
      for (const ask of asks) {
        if (Date.parse(ask.expiresAt ?? '') <= now.getTime()) continue;
        const { item, issue } = queued(identity, producer, ask);
        if (issue) issues.push(issue);
        if (item) candidates.push(item);
      }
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
   * action (Inbox reads, the backstop for a missed event).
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
   *
   * `sourceDecided`: the source (Summer's compare-and-set) already committed
   * this decision, so the queue only mirrors it. A lease guards who may decide
   * the source; it must not keep the queue item open after the source closed
   * (a ghost card). Without it, the lease check is part of the close's own
   * conditional write, so a claim landing after our read still wins.
   */
  async function recordAction(input: {
    readonly itemId: string;
    readonly decision: ApprovalDecision;
    readonly via: ApprovalDecidedVia;
    readonly holder?: string;
    readonly audit?: ApprovalDecisionAudit;
    readonly sourceDecided?: boolean;
  }): Promise<ApprovalActionOutcome> {
    const now = clock();
    const item = await store.get(input.itemId);
    if (!item) return { outcome: 'not_found' };
    const identity = identityOf(item);
    const leaseGated = input.sourceDecided !== true;
    if (item.state === 'open') {
      if (leaseGated && isLeasedByOther(item, input.holder, now)) {
        return { outcome: 'claimed', item, open: await listOpen(identity) };
      }
      const close: ApprovalClose = {
        state: 'decided',
        decision: input.decision,
        decidedVia: input.via,
        decidedAt: now.toISOString(),
        audit: input.audit,
      };
      const key = approvalQueueKey(identity);
      const decided = await store.close(
        item.id,
        close,
        [actionEvent(key, item.id, item.id, input.decision)],
        leaseGated
          ? { holder: input.holder ?? null, now: now.toISOString() }
          : undefined
      );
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
    if (
      leaseGated &&
      settled.state === 'open' &&
      isLeasedByOther(settled, input.holder, now)
    ) {
      return { outcome: 'claimed', item: settled, open };
    }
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
      // The source already decided: mirror it even under another session's
      // lease, or the Inbox keeps showing a decided card.
      return recordAction({
        itemId: item.id,
        decision: input.decision,
        via: input.via,
        sourceDecided: true,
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

  /**
   * The source settled an ask on its own (a fleet decision, a default, a
   * record that is gone): close the open item for that source ref with the
   * caller's close and audit line, so nothing waits on a question that no
   * longer exists (charter guard: lost items 0). Null when nothing was open.
   */
  async function closeForSource(input: {
    readonly identity: ApprovalQueueIdentity;
    readonly source: ApprovalSource;
    readonly sourceRef: string;
    readonly close: Omit<ApprovalClose, 'decidedAt'>;
  }): Promise<QueuedApproval | null> {
    const item = await store.findBySourceRef(
      input.identity,
      input.source,
      input.sourceRef
    );
    if (!item || item.state !== 'open') return null;
    return store.close(
      item.id,
      { ...input.close, decidedAt: clock().toISOString() },
      []
    );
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
    closeForSource,
  };
}

export type ApprovalQueue = ReturnType<typeof createApprovalQueue>;
