import 'server-only';

import {
  approveDistributionDraft,
  listDistributionDraftsForRun,
  rejectDistributionDraft,
} from '@/lib/release-to-revenue/distribution-drafts';
import type { ApprovalSourceDecider } from './decide.server';
import { approvalQueue } from './queue.server';
import { isDraftedBeforeChecks } from './release-draft';
import {
  parseReleaseDraftSourceRef,
  releaseDraftSourceRef,
} from './release-draft-item';

/** Draft statuses an earlier answer of the same kind can leave behind. */
const ANSWERED_STATUSES = {
  approve: new Set(['approved', 'dispatched', 'failed', 'undeliverable']),
  reject: new Set(['rejected']),
} as const;

/**
 * Applies an inbox answer through the draft's own decide path, so every send
 * still passes its link and timing check. A held approval sends nothing and
 * leaves the draft pending with the reason.
 */
export const decideReleaseDraftAtSource: ApprovalSourceDecider = async ({
  id,
  decision,
  decidedBy,
}) => {
  const ref = parseReleaseDraftSourceRef(id);
  if (!ref) return { outcome: 'closed' };
  const input = { ...ref, userId: decidedBy };
  const findDraft = async () =>
    (await listDistributionDraftsForRun(input))?.items.find(
      item => item.id === ref.draftId
    ) ?? null;

  const answered = (status: string | undefined) =>
    status !== undefined && ANSWERED_STATUSES[decision].has(status)
      ? ({ outcome: 'recorded', duplicate: true } as const)
      : ({ outcome: 'conflict' } as const);

  // Only a pending draft may reach the send. A draft already approved may
  // still be sending, so a second approve must never start it again.
  const draft = await findDraft();
  if (!draft) return { outcome: 'closed' };
  if (draft.status !== 'pending') return answered(draft.status);
  if (
    decision === 'approve' &&
    (draft.channel !== 'sms' ||
      draft.platform !== 'sms' ||
      isDraftedBeforeChecks(draft))
  ) {
    return { outcome: 'unsupported' };
  }

  const result =
    decision === 'approve'
      ? await approveDistributionDraft(input)
      : await rejectDistributionDraft(input);
  if (result.ok) return { outcome: 'recorded', duplicate: false };
  if (result.code === 'held') {
    // Sending started (this answer's or one that won the claim) and its result
    // is unknown, so texts may be out: the artist's accept stands.
    if (result.hold.code === 'send-unconfirmed') {
      return { outcome: 'recorded', duplicate: false };
    }
    return { outcome: 'held', reason: result.hold.reason };
  }
  if (result.code === 'already-decided') {
    // The releases page answered between the read above and this call.
    return answered((await findDraft())?.status);
  }
  if (result.code === 'invalid-state') return { outcome: 'conflict' };
  return { outcome: 'closed' };
};

interface ReleasesPageDecision {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
}

/**
 * The releases page refuses the same drafts the inbox does: one written
 * before approvals checked links and dates is never approved.
 */
export async function refuseApprovalDraftedBeforeChecks(
  input: ReleasesPageDecision
): Promise<string | null> {
  const draft = (await listDistributionDraftsForRun(input))?.items.find(
    item => item.id === input.draftId
  );
  return draft?.status === 'pending' && isDraftedBeforeChecks(draft)
    ? 'drafted-before-checks'
    : null;
}

/** A draft answered on the releases page closes its inbox item as decided. */
export function closeInboxItemForReleasesPageDecision(
  decision: 'approve' | 'reject'
) {
  return async (input: ReleasesPageDecision): Promise<void> => {
    await approvalQueue.recordSourceAction({
      identity: { workspace: 'customer', recipientUserId: input.userId },
      source: 'release-draft',
      sourceRef: releaseDraftSourceRef(input.runId, input.draftId),
      decision,
      via: 'web',
    });
  };
}
