import 'server-only';

import { createHash } from 'node:crypto';
import { APP_ROUTES } from '@/constants/routes';
import type {
  DistributionDraftHold,
  ReleaseDistributionDraft,
} from '@/lib/release-to-revenue/types';
import type { ApprovalRequestedSchema } from './contract';
import { APPROVAL_LEASE_MS, type ProducedApproval } from './queue-types';
import {
  RELEASE_DRAFT_SEND_CONFIRMATION,
  type ReleaseDraftHold,
  type ReleaseDraftPayload,
  releaseDraftSourceRef,
} from './release-draft-item';

/**
 * Drafts written before approvals checked links and release dates are never
 * offered for approval; the artist can only reject them. The cutoff is when
 * JovieInc/Jovie#29519 merged those checks.
 */
export const RELEASE_DRAFT_CHECKS_STARTED_AT = '2026-12-23T03:30:01.000Z';

export function isDraftedBeforeChecks(
  draft: Pick<ReleaseDistributionDraft, 'createdAt'>
): boolean {
  const createdAt = Date.parse(draft.createdAt);
  return (
    !Number.isFinite(createdAt) ||
    createdAt < Date.parse(RELEASE_DRAFT_CHECKS_STARTED_AT)
  );
}

/** How long a send with no recorded result stays in the inbox. */
const UNCONFIRMED_SEND_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A claimed send with no recorded result, shown once the claim is older than
 * the queue lease. Sooner, the answer that claimed it still holds its item,
 * and opening a second item for the same draft would supersede that one.
 */
export function isUnconfirmedSendToShow(
  draft: Pick<ReleaseDistributionDraft, 'status' | 'hold'>,
  now: Date
): boolean {
  if (draft.status !== 'approved' || draft.hold?.code !== 'send-unconfirmed') {
    return false;
  }
  const claimedAt = Date.parse(draft.hold.checkedAt);
  return (
    !Number.isFinite(claimedAt) ||
    now.getTime() - claimedAt >= APPROVAL_LEASE_MS.default
  );
}

const PLATFORM_NAMES = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  sms: 'text',
} as const satisfies Record<ReleaseDistributionDraft['platform'], string>;

const SEND_CONFIRMATION_SCHEMA: ApprovalRequestedSchema = {
  type: 'object',
  properties: {
    confirm: {
      type: 'string',
      enum: [RELEASE_DRAFT_SEND_CONFIRMATION],
      title: 'Send this text to your fans',
    },
  },
  required: ['confirm'],
};

/**
 * The material state an answer covers. A hold an approval saved is part of
 * it (each one has its own check time); a hold found when the item opened is
 * not, so a later read can't flip the item back to an answered revision.
 */
export function releaseDraftRevision(input: {
  readonly runId: string;
  readonly draft: ReleaseDistributionDraft;
  readonly draftedBeforeChecks: boolean;
}): string {
  const { runId, draft, draftedBeforeChecks } = input;
  return createHash('sha256')
    .update(
      JSON.stringify([
        runId,
        draft.id,
        draft.channel,
        draft.platform,
        draft.body,
        draft.hold?.code ?? null,
        draft.hold?.checkedAt ?? null,
        draftedBeforeChecks,
      ])
    )
    .digest('hex')
    .slice(0, 32);
}

function audienceFact(
  draft: ReleaseDistributionDraft,
  approxRecipients: number | null
): string {
  if (draft.channel !== 'sms') {
    return `Jovie can't post to ${PLATFORM_NAMES[draft.platform]} for you yet, so approving won't post it.`;
  }
  if (approxRecipients === null) {
    return "We couldn't count the fans who agreed to get texts.";
  }
  if (approxRecipients === 0) {
    return 'No fans have agreed to get texts yet, so nobody would get this.';
  }
  return `Goes to about ${approxRecipients.toLocaleString('en-US')} fans who agreed to get texts.`;
}

function titleFor(draft: ReleaseDistributionDraft, releaseTitle: string) {
  return draft.channel === 'sms'
    ? `Text your fans about "${releaseTitle}"?`
    : `Approve the ${PLATFORM_NAMES[draft.platform]} post for "${releaseTitle}"?`;
}

export function projectReleaseDraft(input: {
  readonly runId: string;
  readonly releaseTitle: string;
  readonly draft: ReleaseDistributionDraft;
  /** Found read-only when the item opens; never saved to the draft. */
  readonly precheckHold: DistributionDraftHold | null;
  readonly approxRecipients: number | null;
  readonly now: Date;
}): ProducedApproval {
  const { runId, releaseTitle, draft, approxRecipients, now } = input;
  const draftedBeforeChecks = isDraftedBeforeChecks(draft);

  let hold: ReleaseDraftHold | null = null;
  if (draft.hold) {
    hold = { ...draft.hold, source: 'approval' };
  } else if (draftedBeforeChecks) {
    hold = {
      code: 'drafted-before-checks',
      reason:
        'Jovie wrote this draft before it checked links and release dates. Nothing was sent. Reject this draft.',
      checkedAt: now.toISOString(),
      source: 'precheck',
    };
  } else if (input.precheckHold) {
    hold = { ...input.precheckHold, source: 'precheck' };
  }

  const payload: ReleaseDraftPayload = {
    runId,
    draftId: draft.id,
    releaseTitle,
    channel: draft.channel,
    platform: draft.platform,
    body: draft.body,
    approxRecipients: draft.channel === 'sms' ? approxRecipients : null,
    hold,
    editHref: APP_ROUTES.RELEASES,
  };

  const unconfirmedSend = draft.hold?.code === 'send-unconfirmed';
  if (unconfirmedSend) {
    const claimedAt = Date.parse(draft.hold?.checkedAt ?? '');
    return {
      sourceRef: releaseDraftSourceRef(runId, draft.id),
      revision: releaseDraftRevision({ runId, draft, draftedBeforeChecks }),
      title: `Sending started for "${releaseTitle}"`,
      recommendation: hold?.reason ?? '',
      facts: [],
      risk: 'outbound',
      screenshotUrl: null,
      decisionDefault: null,
      requestedSchema: null,
      rank: 0,
      createdAt: draft.createdAt,
      expiresAt: new Date(
        (Number.isFinite(claimedAt) ? claimedAt : now.getTime()) +
          UNCONFIRMED_SEND_SHOWN_MS
      ).toISOString(),
      payload,
    };
  }

  return {
    sourceRef: releaseDraftSourceRef(runId, draft.id),
    revision: releaseDraftRevision({ runId, draft, draftedBeforeChecks }),
    title: titleFor(draft, releaseTitle),
    recommendation: hold
      ? hold.reason
      : draft.channel === 'sms'
        ? 'Read the text first. It goes out when you confirm.'
        : 'Read the post first.',
    facts: [audienceFact(draft, approxRecipients)],
    risk: 'outbound',
    screenshotUrl: null,
    decisionDefault: null,
    requestedSchema:
      draft.channel === 'sms' && !draftedBeforeChecks
        ? SEND_CONFIRMATION_SCHEMA
        : null,
    rank: 0,
    createdAt: draft.createdAt,
    payload,
  };
}
