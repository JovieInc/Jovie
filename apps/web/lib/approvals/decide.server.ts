import 'server-only';

import {
  type ApprovalAction,
  type ApprovalContent,
  type ApprovalDecision,
  type ApprovalDecisionVerb,
  approvalActionFromVerb,
  approvalDecisionForAction,
  isValidApprovalContent,
} from './contract';
import { approvalItemType, isApprovalActionAllowed } from './item-types';
import { decideNativeProfileApproval } from './profile-approval-decision.server';
import type {
  ApprovalDecisionAudit,
  ApprovalQueueIdentity,
  QueuedApproval,
} from './queue';
import { approvalQueue } from './queue.server';
import { dbApprovalQueueStore } from './queue-store.server';

/**
 * The one decide path for `jovie.approval/v1` items (JOV-17585).
 *
 * Callers authorize first and pass the recipient scope they proved: an `ov`
 * scope only comes from a founder session (`mobileApprovalAccess`, the
 * founder-confirmation rule of JOV-16877), so a relayed write never reaches
 * here. The decision is applied by the source's own authority (Summer's
 * compare-and-set for Summer cards, JOV-16908; the profile approval lock for
 * creator approvals), then recorded on the queue item. The item's closed
 * event is the append-only audit line: who, which answer, via what, with any
 * content, note and trace.
 *
 * Answers are MCP `ElicitResult` actions; legacy `approve` / `reject` verbs
 * map to `accept` / `decline`. `cancel` is refused until a source can take it,
 * so no item closes while its source still waits.
 */

export interface DecideApprovalInput {
  readonly itemId: string;
  readonly scope: ApprovalQueueIdentity;
  readonly actorUserId: string;
  readonly verb: ApprovalDecisionVerb;
  readonly revision: string;
  readonly via: 'app' | 'web';
  readonly content: ApprovalContent | null;
  readonly note: string | null;
  readonly traceparent: string | null;
}

/**
 * Records a founder decision on the Summer card behind an item. The caller
 * supplies it (Summer's own authority, JOV-16908), so this shared core keeps
 * no import edge into the operator tree.
 */
export type SummerSourceDecider = (input: {
  readonly id: string;
  readonly revision: string;
  readonly decision: ApprovalDecision;
  readonly decidedBy: string;
}) => Promise<
  | { readonly outcome: 'recorded'; readonly duplicate: boolean }
  | { readonly outcome: 'conflict' | 'closed' | 'unsupported' }
>;

/**
 * Records a founder answer on the growth idea behind an item (JOV-17772):
 * accept opens the channel's build issue, decline records the note as an
 * ideator eval case. Supplied by the caller, like the Summer decider.
 */
export type GrowthSourceDecider = (input: {
  readonly id: string;
  readonly revision: string;
  readonly decision: ApprovalDecision;
  readonly note: string | null;
}) => Promise<
  | { readonly outcome: 'recorded'; readonly duplicate: boolean }
  | { readonly outcome: 'conflict' | 'closed' | 'unsupported' }
>;

export interface DecideApprovalSources {
  readonly isSupported: (item: QueuedApproval) => boolean;
  readonly decideSummerCard: SummerSourceDecider;
  readonly decideGrowthIdea: GrowthSourceDecider;
}

export type DecideApprovalError =
  | 'not_found'
  | 'revision_changed'
  | 'decision_not_supported'
  | 'invalid_content'
  | 'decision_conflict'
  | 'approval_closed'
  | 'approval_changed'
  | 'Forbidden';

export type DecideApprovalResult =
  | {
      readonly ok: true;
      readonly action: ApprovalAction;
      readonly decision: ApprovalDecision;
      readonly duplicate: boolean;
      readonly open: readonly QueuedApproval[];
    }
  | {
      readonly ok: false;
      readonly error: DecideApprovalError;
      readonly status: number;
    };

const STATUS: Record<DecideApprovalError, number> = {
  not_found: 404,
  revision_changed: 409,
  decision_not_supported: 403,
  invalid_content: 400,
  decision_conflict: 409,
  approval_closed: 410,
  approval_changed: 409,
  Forbidden: 403,
};

function fail(error: DecideApprovalError): DecideApprovalResult {
  return { ok: false, error, status: STATUS[error] };
}

export async function decideApproval(
  input: DecideApprovalInput,
  { isSupported, decideSummerCard, decideGrowthIdea }: DecideApprovalSources
): Promise<DecideApprovalResult> {
  const action = approvalActionFromVerb(input.verb);
  const item = await dbApprovalQueueStore.get(input.itemId);
  if (
    !item ||
    item.workspace !== input.scope.workspace ||
    item.recipientUserId !== input.scope.recipientUserId
  ) {
    return fail('not_found');
  }
  if (item.revision !== input.revision) return fail('revision_changed');
  const type = approvalItemType(item.itemType, item.workspace, item.source);
  const decision = approvalDecisionForAction(action);
  if (
    !decision ||
    !isApprovalActionAllowed(type, action) ||
    !isSupported(item)
  ) {
    return fail('decision_not_supported');
  }
  if (
    !isValidApprovalContent(
      action === 'accept' ? item.requestedSchema : null,
      input.content
    ) ||
    (input.note !== null && action !== 'decline')
  ) {
    return fail('invalid_content');
  }

  const recorded = async (
    duplicate: boolean,
    open?: readonly QueuedApproval[]
  ): Promise<DecideApprovalResult> => {
    if (!open) await approvalQueue.refill(input.scope);
    return {
      ok: true,
      action,
      decision,
      duplicate,
      open: open ?? (await approvalQueue.listOpen(input.scope)),
    };
  };

  if (item.state === 'decided') {
    // A prior request may have committed the close before consuming its event.
    return item.decision === decision
      ? recorded(true)
      : fail('decision_conflict');
  }
  if (item.state !== 'open') return fail('approval_closed');

  const audit: ApprovalDecisionAudit = {
    decidedBy: input.actorUserId,
    content: input.content,
    note: input.note,
    traceparent: input.traceparent,
  };

  if (item.source === 'profile-approval') {
    const result = await decideNativeProfileApproval({
      approvalId: item.sourceRef,
      actorUserId: input.actorUserId,
      decision,
      revision: input.revision,
      ...(input.note ? { reason: input.note } : {}),
      audit,
    });
    if (result.ok) return recorded(false);
    if (result.reason === 'forbidden') return fail('Forbidden');
    // A concurrent legacy or mobile decision can win the source lock.
    const settled = await dbApprovalQueueStore.get(item.id);
    if (settled?.state === 'decided') {
      return settled.decision === decision
        ? recorded(true)
        : fail('decision_conflict');
    }
    return fail('approval_closed');
  }

  const holder = crypto.randomUUID();
  if (!(await approvalQueue.claim(item.id, holder))) {
    return fail('approval_changed');
  }
  let closed = false;
  try {
    const source =
      item.source === 'growth'
        ? await decideGrowthIdea({
            id: item.sourceRef,
            revision: input.revision,
            decision,
            note: input.note,
          })
        : await decideSummerCard({
            id: item.sourceRef,
            revision: input.revision,
            decision,
            decidedBy: input.actorUserId,
          });
    if (source.outcome !== 'recorded') {
      if (source.outcome === 'unsupported')
        return fail('decision_not_supported');
      return fail(
        source.outcome === 'closed' ? 'approval_closed' : 'decision_conflict'
      );
    }
    const settled = await approvalQueue.recordAction({
      itemId: item.id,
      decision,
      via: input.via,
      holder,
      audit,
      // The source already committed it: mirror, never re-gate.
      sourceDecided: true,
    });
    if (settled.outcome !== 'recorded') return fail('approval_changed');
    closed = true;
    return recorded(source.duplicate || settled.duplicate, settled.open);
  } finally {
    if (!closed) await approvalQueue.release(item.id, holder);
  }
}
