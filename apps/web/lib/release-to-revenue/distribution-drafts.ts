import 'server-only';

import { and, eq } from 'drizzle-orm';
import { recordWorkflowRunOutcome } from '@/lib/connectors/workflows/outcome-attribution';
import { db } from '@/lib/db';
import { workflowRuns } from '@/lib/db/schema/connectors';
import { captureError } from '@/lib/error-tracking';
import {
  computeDraftPayloadDigest,
  deliverApprovedDistributionDraft,
} from '@/lib/release-to-revenue/distribution-delivery';
import { logger } from '@/lib/utils/logger';
import { findDraftHold } from './draft-readiness';
import type {
  DistributionDraftHold,
  ReleaseDistributionDraft,
  ReleaseDistributionDrafts,
  ReleaseToRevenueRunStepOutputs,
} from './types';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from './types';

const SOCIAL_POST_COUNT = 3;
const MAX_SAVE_ATTEMPTS = 10;

function isTerminalDraftStatus(
  status: ReleaseDistributionDraft['status']
): boolean {
  // `approved` is persisted but non-terminal: one approval claimed the send and
  // no result is recorded. It is never sent again, so the run stays in
  // waiting_for_approval with the draft's hold saying why.
  return (
    status === 'rejected' ||
    status === 'dispatched' ||
    status === 'failed' ||
    status === 'undeliverable'
  );
}

function allDraftsTerminal(
  drafts: ReleaseDistributionDrafts | undefined
): boolean {
  if (!drafts || drafts.items.length === 0) {
    return false;
  }

  return drafts.items.every(draft => isTerminalDraftStatus(draft.status));
}

/**
 * A `dispatched` status only counts as activation when it carries provider
 * acceptance evidence. Legacy status-only receipts (pre-provider dispatch)
 * are treated as unverified and never trigger outcome recording.
 */
function hasVerifiedDispatchedDraft(
  drafts: ReleaseDistributionDrafts | undefined
): boolean {
  return Boolean(
    drafts?.items.some(
      draft =>
        draft.status === 'dispatched' && draft.delivery?.state === 'accepted'
    )
  );
}

interface OwnedRun {
  readonly id: string;
  readonly userId: string;
  readonly status: WorkflowRunStatus;
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
}

async function loadOwnedRun(input: {
  readonly runId: string;
  readonly userId: string;
}): Promise<OwnedRun | null> {
  const [run] = await db
    .select({
      id: workflowRuns.id,
      kind: workflowRuns.kind,
      userId: workflowRuns.userId,
      status: workflowRuns.status,
      stepOutputs: workflowRuns.stepOutputs,
    })
    .from(workflowRuns)
    .where(eq(workflowRuns.id, input.runId))
    .limit(1);

  if (
    !run ||
    run.kind !== RELEASE_TO_REVENUE_WORKFLOW_KIND ||
    run.userId !== input.userId
  ) {
    return null;
  }

  return {
    id: run.id,
    userId: input.userId,
    status: run.status as WorkflowRunStatus,
    stepOutputs: run.stepOutputs as ReleaseToRevenueRunStepOutputs,
  };
}

function updateDraftInStepOutputs(
  stepOutputs: ReleaseToRevenueRunStepOutputs,
  draftId: string,
  updater: (draft: ReleaseDistributionDraft) => ReleaseDistributionDraft
): ReleaseToRevenueRunStepOutputs | null {
  const drafts = stepOutputs.distributionDrafts;
  if (!drafts) {
    return null;
  }

  let found = false;
  const items = drafts.items.map(draft => {
    if (draft.id !== draftId) {
      return draft;
    }

    found = true;
    return updater(draft);
  });

  if (!found) {
    return null;
  }

  return {
    ...stepOutputs,
    distributionDrafts: {
      ...drafts,
      items,
    },
  };
}

export async function listDistributionDraftsForRun(input: {
  readonly runId: string;
  readonly userId: string;
}): Promise<ReleaseDistributionDrafts | null> {
  const run = await loadOwnedRun(input);
  return run?.stepOutputs.distributionDrafts ?? null;
}

export type DecideDistributionDraftResult =
  | {
      readonly ok: true;
      readonly draft: ReleaseDistributionDraft;
      readonly runStatus: WorkflowRunStatus;
    }
  | {
      readonly ok: false;
      readonly code: 'held';
      readonly hold: DistributionDraftHold;
      readonly draft: ReleaseDistributionDraft;
      readonly runStatus: WorkflowRunStatus;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'not-found'
        | 'draft-not-found'
        | 'already-decided'
        | 'invalid-state';
    };

type WorkflowRunStatus =
  | 'queued'
  | 'running'
  | 'waiting_for_approval'
  | 'completed'
  | 'failed';

/**
 * Save the outputs only if the run still holds exactly what they were computed
 * from. Returns false, with nothing written, when anything changed since.
 */
async function persistStepOutputs(input: {
  readonly run: OwnedRun;
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
  readonly nextRunStatus: WorkflowRunStatus;
}): Promise<boolean> {
  const { run } = input;
  const saved = await db
    .update(workflowRuns)
    .set({
      stepOutputs: input.stepOutputs,
      status: input.nextRunStatus,
      updatedAt: new Date(),
      ...(input.nextRunStatus === 'completed'
        ? { currentStep: 'completed' }
        : {}),
    })
    .where(
      and(
        eq(workflowRuns.id, run.id),
        eq(workflowRuns.stepOutputs, run.stepOutputs)
      )
    )
    .returning({ id: workflowRuns.id });
  if (saved.length === 0) {
    return false;
  }

  if (
    input.nextRunStatus === 'completed' &&
    hasVerifiedDispatchedDraft(input.stepOutputs.distributionDrafts)
  ) {
    try {
      await recordWorkflowRunOutcome(run.id);
    } catch (err) {
      logger.error(
        '[release-to-revenue] failed to record workflow run outcome',
        { runId: run.id, err }
      );
    }
  }
  return true;
}

type MoveDraftResult =
  | { readonly moved: true; readonly run: OwnedRun }
  | {
      readonly moved: false;
      readonly current: ReleaseDistributionDraft | undefined;
    };

/**
 * Replace one draft only while it is still in the `from` status, so of any
 * number of decisions racing on a draft exactly one gets through. A change
 * elsewhere in the run is read again and kept.
 */
async function moveDraft(input: {
  readonly run: OwnedRun;
  readonly from: ReleaseDistributionDraft['status'];
  readonly to: ReleaseDistributionDraft;
}): Promise<MoveDraftResult> {
  const { from, to } = input;
  let run: OwnedRun | null = input.run;

  for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt++) {
    const current = run?.stepOutputs.distributionDrafts?.items.find(
      item => item.id === to.id
    );
    const stepOutputs =
      run && current?.status === from
        ? updateDraftInStepOutputs(run.stepOutputs, to.id, () => to)
        : null;
    if (!run || !stepOutputs) {
      return { moved: false, current };
    }

    const status = allDraftsTerminal(stepOutputs.distributionDrafts)
      ? 'completed'
      : 'waiting_for_approval';
    if (await persistStepOutputs({ run, stepOutputs, nextRunStatus: status })) {
      return { moved: true, run: { ...run, status, stepOutputs } };
    }
    run = await loadOwnedRun({ runId: run.id, userId: run.userId });
  }

  throw new Error('Release run kept changing; the draft was not saved');
}

function unconfirmedSendHold(startedAt: string): DistributionDraftHold {
  return {
    code: 'send-unconfirmed',
    reason:
      'Sending started, but we have no record of how it ended. It may have gone out, so it will not be sent again.',
    checkedAt: startedAt,
  };
}

/** The answer for a draft whose send was claimed and has no recorded result. */
function unconfirmedSend(
  claimed: ReleaseDistributionDraft
): DecideDistributionDraftResult {
  const hold =
    claimed.hold ??
    unconfirmedSendHold(claimed.decidedAt ?? new Date().toISOString());
  return {
    ok: false,
    code: 'held',
    hold,
    draft: { ...claimed, hold },
    runStatus: 'waiting_for_approval',
  };
}

/** The answer when another decision on the draft got there first. */
function lostDecision(
  current: ReleaseDistributionDraft | undefined
): DecideDistributionDraftResult {
  return current?.status === 'approved'
    ? unconfirmedSend(current)
    : { ok: false, code: 'already-decided' };
}

/**
 * The claim on a send. It carries the unconfirmed hold from the start, so a
 * process that dies mid-send leaves the truth behind without anyone returning.
 */
function buildClaimedDraft(
  draft: ReleaseDistributionDraft,
  runId: string
): ReleaseDistributionDraft {
  const decidedAt = new Date().toISOString();
  return {
    ...draft,
    status: 'approved',
    decidedAt,
    payloadDigest: computeDraftPayloadDigest(draft.body),
    idempotencyKey: `${runId}:${draft.id}`,
    hold: unconfirmedSendHold(decidedAt),
  };
}

/**
 * Attempt provider delivery for a draft this approval claimed and persist the
 * settled state. `dispatched` is only written with provider-acceptance
 * evidence; otherwise the draft lands in `failed`/`undeliverable` with the
 * reason. If delivery or the save breaks, the claim stays and nothing is resent.
 */
async function dispatchAndPersist(input: {
  readonly run: OwnedRun;
  readonly claimed: ReleaseDistributionDraft;
}): Promise<DecideDistributionDraftResult> {
  const { run, claimed } = input;
  const runId = run.id;

  try {
    const result = await deliverApprovedDistributionDraft({
      draft: claimed,
      stepOutputs: run.stepOutputs,
      runId,
    });

    logger.info('[release-to-revenue] distribution draft delivery settled', {
      draftId: claimed.id,
      runId,
      channel: claimed.channel,
      platform: claimed.platform,
      status: result.status,
      deliveryState: result.delivery.state,
    });

    const { hold, ...approved } = claimed;
    const settled: ReleaseDistributionDraft = {
      ...approved,
      status: result.status,
      delivery: result.delivery,
      ...(result.status === 'dispatched'
        ? {
            dispatchedAt:
              result.delivery.acceptedAt ?? new Date().toISOString(),
          }
        : {}),
      // A timed-out text may still have reached the fan.
      ...(result.delivery.retryable ? { hold } : {}),
    };

    const move = await moveDraft({ run, from: 'approved', to: settled });
    return move.moved
      ? { ok: true, draft: settled, runStatus: move.run.status }
      : lostDecision(move.current);
  } catch (err) {
    await captureError('release-to-revenue draft send is unconfirmed', err, {
      runId,
      draftId: claimed.id,
    });
    return unconfirmedSend(claimed);
  }
}

async function decideDistributionDraft(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
  readonly decision: 'approve' | 'reject';
}): Promise<DecideDistributionDraftResult> {
  const run = await loadOwnedRun(input);
  if (!run) {
    return { ok: false, code: 'not-found' };
  }

  const draft = run.stepOutputs.distributionDrafts?.items.find(
    item => item.id === input.draftId
  );
  if (!draft) {
    return { ok: false, code: 'draft-not-found' };
  }

  if (input.decision === 'reject') {
    if (draft.status === 'rejected') {
      return { ok: true, draft, runStatus: run.status };
    }

    const rejected: ReleaseDistributionDraft = {
      ...draft,
      status: 'rejected',
      decidedAt: new Date().toISOString(),
    };
    const move = await moveDraft({ run, from: 'pending', to: rejected });
    return move.moved
      ? { ok: true, draft: rejected, runStatus: move.run.status }
      : { ok: false, code: 'already-decided' };
  }

  // approve
  if (draft.status === 'dispatched') {
    return { ok: true, draft, runStatus: run.status };
  }
  if (draft.status !== 'pending') {
    return lostDecision(draft);
  }

  const hold = await findDraftHold({ draft, stepOutputs: run.stepOutputs });

  // The check can take seconds, so decide on the run as it is now.
  const currentRun = await loadOwnedRun(input);
  if (!currentRun) {
    return { ok: false, code: 'not-found' };
  }

  if (hold) {
    const held: ReleaseDistributionDraft = { ...draft, hold };
    const move = await moveDraft({
      run: currentRun,
      from: 'pending',
      to: held,
    });
    if (!move.moved) {
      return lostDecision(move.current);
    }
    logger.info('[release-to-revenue] distribution draft held', {
      draftId: draft.id,
      runId: input.runId,
      code: hold.code,
    });
    return {
      ok: false,
      code: 'held',
      hold,
      draft: held,
      runStatus: move.run.status,
    };
  }

  // Only the approval that wins this claim may reach a provider.
  const claimed = buildClaimedDraft(draft, input.runId);
  const claim = await moveDraft({
    run: currentRun,
    from: 'pending',
    to: claimed,
  });
  return claim.moved
    ? dispatchAndPersist({ run: claim.run, claimed })
    : lostDecision(claim.current);
}

export async function approveDistributionDraft(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
}): Promise<DecideDistributionDraftResult> {
  return decideDistributionDraft({ ...input, decision: 'approve' });
}

export async function rejectDistributionDraft(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
}): Promise<DecideDistributionDraftResult> {
  return decideDistributionDraft({ ...input, decision: 'reject' });
}

export const DISTRIBUTION_DRAFT_EXPECTED_COUNTS = {
  socialPosts: SOCIAL_POST_COUNT,
  sms: 1,
  total: SOCIAL_POST_COUNT + 1,
} as const;
