import 'server-only';

import { eq } from 'drizzle-orm';
import { recordWorkflowRunOutcome } from '@/lib/connectors/workflows/outcome-attribution';
import { db } from '@/lib/db';
import { workflowRuns } from '@/lib/db/schema/connectors';
import { publicEnv } from '@/lib/env-public';
import {
  computeDraftPayloadDigest,
  deliverApprovedDistributionDraft,
} from '@/lib/release-to-revenue/distribution-delivery';
import { logger } from '@/lib/utils/logger';
import {
  findDraftHold,
  loadReleaseTiming,
  type ReleaseTiming,
} from './draft-readiness';
import { checkLink } from './link-check';
import type {
  DistributionDraftHold,
  ReleaseDistributionDraft,
  ReleaseDistributionDrafts,
  ReleaseToRevenueRunStepOutputs,
  ReleaseToRevenueStoreListing,
  ResolvedDesignPartnerConfig,
} from './types';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from './types';

const SOCIAL_POST_COUNT = 3;

function buildAbsoluteUrl(path: string): string {
  const base = publicEnv.NEXT_PUBLIC_PROFILE_URL.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function findFirstWorkingLink(
  links: readonly string[]
): Promise<string | null> {
  const results = await Promise.all(links.map(checkLink));
  return links.find((_, index) => results[index] === 'working') ?? null;
}

/**
 * The page of a merch item this run listed for sale, or null when there is
 * none a fan can open. There is no merch index page to fall back to.
 */
async function resolveMerchDropLink(
  creatorUsername: string,
  storeListing: ReleaseToRevenueStoreListing
): Promise<string | null> {
  if (storeListing.status === 'connect-not-ready') return null;
  return findFirstWorkingLink(
    storeListing.merchCardIds.map(id =>
      buildAbsoluteUrl(`/${creatorUsername}/merch/${id}`)
    )
  );
}

/**
 * The release's own page, or a streaming link when that page is gone. A page
 * that gave no answer is kept: approval checks it again before any send.
 */
async function resolveReleaseLink(
  stepOutputs: ReleaseToRevenueRunStepOutputs
): Promise<string | null> {
  const { release, designPartner } = stepOutputs;
  const releasePage = buildAbsoluteUrl(
    release.smartLinkPath ??
      (release.slug
        ? `/${designPartner.creatorUsername}/${release.slug}`
        : `/${designPartner.creatorUsername}`)
  );
  if ((await checkLink(releasePage)) !== 'broken') return releasePage;
  return findFirstWorkingLink(release.links.map(link => link.url));
}

function buildReleaseLines(
  title: string,
  link: string,
  timing: ReleaseTiming
): {
  readonly announcement: string;
  readonly cta: string;
  readonly sms: string;
} {
  if (timing === 'new') {
    return {
      announcement: `New music is live. "${title}" is out now. Listen: ${link}`,
      cta: `Tap in for "${title}". ${link}`,
      sms: `"${title}" is out now. Listen: ${link}`,
    };
  }
  if (timing === 'upcoming') {
    return {
      announcement: `"${title}" is coming soon. ${link}`,
      cta: `"${title}" is almost here. ${link}`,
      sms: `"${title}" is coming soon. ${link}`,
    };
  }
  return {
    announcement: `Listen to "${title}": ${link}`,
    cta: `Tap in for "${title}". ${link}`,
    sms: `Listen to "${title}": ${link}`,
  };
}

export function buildDistributionDrafts(input: {
  readonly releaseTitle: string;
  readonly releaseLink: string;
  readonly merchDropLink: string | null;
  readonly platform: ResolvedDesignPartnerConfig['socialAccount']['platform'];
  /** Defaults to wording that makes no claim about when the music came out. */
  readonly timing?: ReleaseTiming;
  readonly createdAt?: string;
}): ReleaseDistributionDrafts {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const lines = buildReleaseLines(
    input.releaseTitle,
    input.releaseLink,
    input.timing ?? 'anytime'
  );
  const merchLine = input.merchDropLink
    ? `Shop the drop: ${input.merchDropLink}`
    : null;

  const posts: Pick<ReleaseDistributionDraft, 'variant' | 'body'>[] = [
    { variant: 'announcement', body: lines.announcement },
    ...(merchLine
      ? [
          {
            variant: 'merch_teaser' as const,
            body: `"${input.releaseTitle}" merch is ready. ${merchLine}`,
          },
        ]
      : []),
    { variant: 'listen_cta', body: lines.cta },
  ];

  const socialPosts: ReleaseDistributionDraft[] = posts.map(post => ({
    ...post,
    id: crypto.randomUUID(),
    channel: 'social_post',
    platform: input.platform,
    status: 'pending',
    createdAt,
  }));

  const smsDraft: ReleaseDistributionDraft = {
    id: crypto.randomUUID(),
    channel: 'sms',
    platform: 'sms',
    variant: 'sms_blast',
    body: merchLine ? `${lines.sms}. ${merchLine}` : lines.sms,
    status: 'pending',
    createdAt,
  };

  return {
    releaseLink: input.releaseLink,
    merchDropLink: input.merchDropLink,
    items: [...socialPosts, smsDraft],
  };
}

/** Returns null when the release has no page or streaming link that works. */
export async function generateDistributionDraftsForRun(input: {
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
  readonly storeListing: ReleaseToRevenueStoreListing;
  readonly now?: Date;
}): Promise<ReleaseDistributionDrafts | null> {
  const { stepOutputs, storeListing } = input;
  const { release, designPartner } = stepOutputs;
  const [releaseLink, merchDropLink, facts] = await Promise.all([
    resolveReleaseLink(stepOutputs),
    resolveMerchDropLink(designPartner.creatorUsername, storeListing),
    loadReleaseTiming(stepOutputs, input.now ?? new Date()),
  ]);
  if (!releaseLink || !facts) return null;

  return buildDistributionDrafts({
    releaseTitle: release.title,
    releaseLink,
    merchDropLink,
    platform: designPartner.socialAccount.platform,
    timing: facts.timing,
    createdAt: stepOutputs.triggeredAt,
  });
}

function isTerminalDraftStatus(
  status: ReleaseDistributionDraft['status']
): boolean {
  // `approved` is persisted but non-terminal: it means the provider attempt
  // has not settled (e.g. crash between approval and dispatch). The run stays
  // in waiting_for_approval until a retry resolves the delivery outcome.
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

async function loadOwnedRun(input: {
  readonly runId: string;
  readonly userId: string;
}): Promise<{
  readonly id: string;
  readonly status: WorkflowRunStatus;
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
} | null> {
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

async function persistStepOutputs(input: {
  readonly runId: string;
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
  readonly nextRunStatus: WorkflowRunStatus;
}): Promise<void> {
  await db
    .update(workflowRuns)
    .set({
      stepOutputs: input.stepOutputs,
      status: input.nextRunStatus,
      updatedAt: new Date(),
      ...(input.nextRunStatus === 'completed'
        ? { currentStep: 'completed' }
        : {}),
    })
    .where(eq(workflowRuns.id, input.runId));

  if (
    input.nextRunStatus === 'completed' &&
    hasVerifiedDispatchedDraft(input.stepOutputs.distributionDrafts)
  ) {
    try {
      await recordWorkflowRunOutcome(input.runId);
    } catch (err) {
      logger.error(
        '[release-to-revenue] failed to record workflow run outcome',
        { runId: input.runId, err }
      );
    }
  }
}

function buildApprovedDraft(
  draft: ReleaseDistributionDraft,
  runId: string
): ReleaseDistributionDraft {
  const { hold: _hold, ...passed } = draft;
  return {
    ...passed,
    status: 'approved',
    decidedAt: new Date().toISOString(),
    payloadDigest: computeDraftPayloadDigest(draft.body),
    idempotencyKey: `${runId}:${draft.id}`,
  };
}

/**
 * Put a draft that is no longer true back to pending with the reason, so the
 * artist can fix the page and approve again, or reject it.
 */
async function holdAndPersist(input: {
  readonly runId: string;
  readonly run: NonNullable<Awaited<ReturnType<typeof loadOwnedRun>>>;
  readonly draft: ReleaseDistributionDraft;
  readonly hold: DistributionDraftHold;
}): Promise<DecideDistributionDraftResult> {
  const { runId, run, hold } = input;
  const {
    decidedAt: _decidedAt,
    payloadDigest: _payloadDigest,
    idempotencyKey: _idempotencyKey,
    ...undecided
  } = input.draft;
  const draft: ReleaseDistributionDraft = {
    ...undecided,
    status: 'pending',
    hold,
  };
  const stepOutputs = updateDraftInStepOutputs(
    run.stepOutputs,
    draft.id,
    () => draft
  );
  if (!stepOutputs) {
    return { ok: false, code: 'draft-not-found' };
  }

  logger.info('[release-to-revenue] distribution draft held', {
    draftId: draft.id,
    runId,
    code: hold.code,
  });
  await persistStepOutputs({
    runId,
    stepOutputs,
    nextRunStatus: 'waiting_for_approval',
  });
  return {
    ok: false,
    code: 'held',
    hold,
    draft,
    runStatus: 'waiting_for_approval',
  };
}

type DistributionDraftDecision = 'approve' | 'reject';

/**
 * Attempt provider delivery for an approved draft and persist the settled
 * state. `dispatched` is only written with provider-acceptance evidence;
 * otherwise the draft lands in `failed`/`undeliverable` with the reason.
 */
async function dispatchAndPersist(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly run: NonNullable<Awaited<ReturnType<typeof loadOwnedRun>>>;
  readonly approvedDraft: ReleaseDistributionDraft;
}): Promise<DecideDistributionDraftResult> {
  const { runId, draftId, run, approvedDraft } = input;

  const result = await deliverApprovedDistributionDraft({
    draft: approvedDraft,
    stepOutputs: run.stepOutputs,
    runId,
  });

  logger.info('[release-to-revenue] distribution draft delivery settled', {
    draftId,
    runId,
    channel: approvedDraft.channel,
    platform: approvedDraft.platform,
    status: result.status,
    deliveryState: result.delivery.state,
  });

  const settledDraft: ReleaseDistributionDraft = {
    ...approvedDraft,
    status: result.status,
    delivery: result.delivery,
    ...(result.status === 'dispatched'
      ? {
          dispatchedAt: result.delivery.acceptedAt ?? new Date().toISOString(),
        }
      : {}),
  };

  const nextStepOutputs = updateDraftInStepOutputs(
    run.stepOutputs,
    draftId,
    () => settledDraft
  );
  if (!nextStepOutputs) {
    return { ok: false, code: 'draft-not-found' };
  }

  const nextRunStatus = allDraftsTerminal(nextStepOutputs.distributionDrafts)
    ? 'completed'
    : 'waiting_for_approval';

  await persistStepOutputs({
    runId,
    stepOutputs: nextStepOutputs,
    nextRunStatus,
  });

  return { ok: true, draft: settledDraft, runStatus: nextRunStatus };
}

async function decideDistributionDraft(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
  readonly decision: DistributionDraftDecision;
}): Promise<DecideDistributionDraftResult> {
  const run = await loadOwnedRun(input);
  if (!run) {
    return { ok: false, code: 'not-found' };
  }

  const drafts = run.stepOutputs.distributionDrafts;
  const draft = drafts?.items.find(item => item.id === input.draftId);
  if (!draft) {
    return { ok: false, code: 'draft-not-found' };
  }

  if (input.decision === 'reject') {
    if (draft.status === 'rejected') {
      return { ok: true, draft, runStatus: run.status };
    }
    if (draft.status !== 'pending') {
      return { ok: false, code: 'already-decided' };
    }

    const rejectedDraft: ReleaseDistributionDraft = {
      ...draft,
      status: 'rejected',
      decidedAt: new Date().toISOString(),
    };
    const nextStepOutputs = updateDraftInStepOutputs(
      run.stepOutputs,
      input.draftId,
      () => rejectedDraft
    );
    if (!nextStepOutputs) {
      return { ok: false, code: 'draft-not-found' };
    }

    const nextRunStatus = allDraftsTerminal(nextStepOutputs.distributionDrafts)
      ? 'completed'
      : 'waiting_for_approval';

    await persistStepOutputs({
      runId: input.runId,
      stepOutputs: nextStepOutputs,
      nextRunStatus,
    });

    return { ok: true, draft: rejectedDraft, runStatus: nextRunStatus };
  }

  // approve
  if (draft.status === 'dispatched') {
    return { ok: true, draft, runStatus: run.status };
  }

  if (draft.status !== 'pending' && draft.status !== 'approved') {
    // failed/undeliverable are terminal: no auto-retry, so a provider that may
    // have accepted a timed-out send is never double-posted.
    return { ok: false, code: 'already-decided' };
  }

  // Every path to a provider passes this check, including a retried approval.
  const hold = await findDraftHold({ draft, stepOutputs: run.stepOutputs });

  // The check can take seconds, so decide on the run as it is now.
  const currentRun = await loadOwnedRun(input);
  const currentDraft = currentRun?.stepOutputs.distributionDrafts?.items.find(
    item => item.id === input.draftId
  );
  if (!currentRun || currentDraft?.status !== draft.status) {
    return { ok: false, code: 'already-decided' };
  }

  if (hold) {
    return holdAndPersist({
      runId: input.runId,
      run: currentRun,
      draft: currentDraft,
      hold,
    });
  }

  if (currentDraft.status === 'approved') {
    // Approval was persisted but the provider attempt never settled (crash or
    // retry). Re-attempt delivery under the same idempotency key.
    return dispatchAndPersist({
      runId: input.runId,
      draftId: input.draftId,
      run: currentRun,
      approvedDraft: currentDraft,
    });
  }

  const approvedDraft = buildApprovedDraft(currentDraft, input.runId);
  const approvedStepOutputs = updateDraftInStepOutputs(
    currentRun.stepOutputs,
    input.draftId,
    () => approvedDraft
  );
  if (!approvedStepOutputs) {
    return { ok: false, code: 'draft-not-found' };
  }

  // Persist the approved intent (payload digest + idempotency key) BEFORE the
  // provider call, so a crash mid-send leaves a replayable approved record.
  await persistStepOutputs({
    runId: input.runId,
    stepOutputs: approvedStepOutputs,
    nextRunStatus: 'waiting_for_approval',
  });

  return dispatchAndPersist({
    runId: input.runId,
    draftId: input.draftId,
    run: currentRun,
    approvedDraft,
  });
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
