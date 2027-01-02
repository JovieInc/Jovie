import 'server-only';

import { z } from 'zod';
import type { AccessPolicy } from '@/lib/api/route-pipeline';
import {
  APPROVAL_CONTRACT,
  type ApprovalAction,
  type ApprovalDecision,
  type ApprovalItem,
  approvalActionFromVerb,
} from '@/lib/approvals/contract';
import {
  type ApprovalQueueIdentity,
  OVIE_FOUNDER_QUEUE,
  type QueuedApproval,
} from '@/lib/approvals/queue';
import {
  isReleaseDraftActionable,
  releaseDraftPayloadSchema,
  releaseDraftSteps,
} from '@/lib/approvals/release-draft-item';
import {
  DESIGN_CANDIDATE_IMAGE_NAME,
  DESIGN_CANDIDATE_IMAGE_ROUTE,
  designCandidateIdempotencyKey,
  designCandidateImagePath,
  designCandidateStatusQuerySchema,
} from '@/lib/ovie/design-candidates';
import { privacyErrorResponse } from '@/lib/ovie/privacy-lock/access';
import { assertOviePrivacyUnlocked } from '@/lib/ovie/privacy-lock/server';
import { supportsNativeSummerDecision } from '@/lib/ovie/summer-card-decision-policy';
import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  type SummerCard,
  summerBuyerScreenshotHref,
  summerBuyerScreenshotSchema,
} from '@/lib/ovie/summer-cards';
import { authorizeFounderSummerUser } from '@/lib/ovie/summer-founder-auth';
import { resolveMobileReadyProfile } from './ready-profile-route';
import { authorizeMobileWorkspace } from './workspace';

function deny(error: string, status: number) {
  return { ok: false as const, status, body: { error } };
}

export interface MobileApprovalAccess {
  readonly scope: ApprovalQueueIdentity;
  readonly actorUserId: string;
}

export const mobileApprovalAccess: AccessPolicy<MobileApprovalAccess> = {
  name: 'mobile-approval-recipient',
  async authorize(request) {
    const bearer = request.headers.get('authorization');
    if (!bearer || !/^Bearer \S+$/iu.test(bearer))
      return deny('Unauthorized', 401);

    const resolved = await resolveMobileReadyProfile(
      new Request(request.url, { headers: { authorization: bearer } })
    );
    if (!resolved.ok) {
      return {
        ok: false,
        status: resolved.response.status,
        body: await resolved.response.json(),
      };
    }

    const recipientUserId = resolved.context.clerkUserId;
    const access = await authorizeMobileWorkspace(
      new URL(request.url).searchParams.get('workspace'),
      recipientUserId
    );
    if (!access.ok) return deny(access.error, access.status);

    const { workspace } = access;
    if (workspace === 'ov') {
      const authorization = authorizeFounderSummerUser(recipientUserId);
      if (authorization === 'unconfigured')
        return deny('Approvals unavailable', 503);
      if (authorization === 'forbidden') return deny('Forbidden', 403);

      try {
        await assertOviePrivacyUnlocked({
          userId: recipientUserId,
          sessionId: resolved.context.sessionId,
        });
      } catch (error) {
        const response = privacyErrorResponse(error);
        return {
          ok: false,
          status: response.status,
          body: await response.json(),
        };
      }
    }

    return {
      ok: true,
      auth: {
        scope:
          workspace === 'ov'
            ? OVIE_FOUNDER_QUEUE
            : { workspace, recipientUserId },
        actorUserId: recipientUserId,
      },
    };
  },
};

function protectedScreenshotPath(item: QueuedApproval): string | null {
  if (item.workspace !== 'ov' || item.source !== 'summer') return null;
  if (!item.payload || typeof item.payload !== 'object') return null;
  const capture = summerBuyerScreenshotSchema.safeParse(
    (item.payload as { buyerScreenshot?: unknown }).buyerScreenshot
  );
  return capture.success ? summerBuyerScreenshotHref(capture.data) : null;
}

/** Resolve a frame attached to this exact Pen candidate. The ref is never fetched. */
export function mobileDesignFrame(
  item: QueuedApproval,
  payload = item.payload
) {
  if (
    item.workspace !== OVIE_FOUNDER_QUEUE.workspace ||
    item.recipientUserId !== OVIE_FOUNDER_QUEUE.recipientUserId ||
    item.state !== 'open' ||
    item.source !== 'summer' ||
    !payload ||
    typeof payload !== 'object'
  ) {
    return null;
  }

  const card = payload as Partial<SummerCard>;
  if (
    card.id !== item.sourceRef ||
    card.kind !== 'taste' ||
    card.product !== 'jov' ||
    card.status !== 'pending' ||
    !Array.isArray(card.evidence)
  ) {
    return null;
  }

  for (const ref of card.evidence) {
    if (typeof ref !== 'string') continue;
    const url = URL.parse(ref);
    if (
      !url ||
      !['https://jov.ie', 'https://staging.jov.ie'].includes(url.origin) ||
      !url.pathname.startsWith(DESIGN_CANDIDATE_IMAGE_ROUTE)
    ) {
      continue;
    }

    const [requestId = '', candidate = '', image] = url.pathname
      .slice(DESIGN_CANDIDATE_IMAGE_ROUTE.length)
      .split('/');
    if (
      !designCandidateStatusQuerySchema.safeParse({ requestId, candidate })
        .success ||
      !image?.startsWith('frame-') ||
      !DESIGN_CANDIDATE_IMAGE_NAME.test(image)
    ) {
      continue;
    }
    const key = designCandidateIdempotencyKey(requestId, candidate);
    if (
      card.idempotencyKey === key &&
      item.sourceRef === summerCardId(key) &&
      ref === url.origin + designCandidateImagePath(requestId, candidate, image)
    ) {
      return { requestId, candidate, image };
    }
  }

  return null;
}

function draftDecisions(item: QueuedApproval): ApprovalDecision[] {
  if (item.workspace !== 'customer' || item.risk !== 'outbound') return [];
  const parsed = releaseDraftPayloadSchema.safeParse(item.payload);
  if (!parsed.success) return [];
  const { hold } = parsed.data;
  const steps = releaseDraftSteps(hold);
  const decisions: ApprovalDecision[] = [];
  if (
    (steps.includes('approve') || steps.includes('retry')) &&
    isReleaseDraftActionable(parsed.data) &&
    item.requestedSchema?.required?.includes('confirm')
  ) {
    decisions.push('approve');
  }
  if (steps.includes('reject')) decisions.push('reject');
  return decisions;
}

export function isNativeDecisionSupported(
  item: QueuedApproval,
  decision?: ApprovalDecision | null
): boolean {
  if (item.source === 'release-draft') {
    const available = draftDecisions(item);
    return decision ? available.includes(decision) : available.length > 0;
  }
  if (item.workspace === 'customer' && item.source === 'profile-approval') {
    return z.uuid().safeParse(item.sourceRef).success;
  }
  if (item.workspace === 'ov' && item.source === 'linear') {
    return item.itemType === 'ov.linear.needs-tim';
  }
  return (
    item.workspace === 'ov' &&
    item.source === 'summer' &&
    item.risk === 'low' &&
    supportsNativeSummerDecision(item.payload)
  );
}

/** Keep producer payloads and queue bookkeeping server-side. */
function mobileApproval(item: QueuedApproval): ApprovalItem & {
  readonly protectedScreenshotPath: string | null;
  readonly hasProtectedDesignFrame: boolean;
  readonly availableDecisions: readonly ApprovalDecision[];
  readonly availableActions: readonly ApprovalAction[];
} {
  const availableDecisions: ApprovalDecision[] =
    item.source === 'release-draft'
      ? draftDecisions(item)
      : isNativeDecisionSupported(item)
        ? ['approve', 'reject']
        : [];
  return {
    contract: item.contract,
    id: item.id,
    recipientUserId: item.recipientUserId,
    workspace: item.workspace,
    itemType: item.itemType,
    source: item.source,
    actor: item.actor,
    // The asker's opaque resume state never leaves the server.
    origin: item.origin && { ...item.origin, requestState: null },
    sourceRef: item.sourceRef,
    revision: item.revision,
    dedupeKey: item.dedupeKey,
    title: item.title,
    recommendation: item.recommendation,
    facts: item.facts,
    risk: item.risk,
    screenshotUrl: item.screenshotUrl,
    protectedScreenshotPath: protectedScreenshotPath(item),
    hasProtectedDesignFrame: mobileDesignFrame(item) !== null,
    availableDecisions,
    availableActions: availableDecisions.map(approvalActionFromVerb),
    deepLink: item.deepLink,
    decisionDefault: item.decisionDefault,
    requestedSchema: item.requestedSchema,
    evidence: item.evidence,
    spend: item.spend,
    expiresAt: item.expiresAt,
    traceparent: item.traceparent,
    state: item.state,
    createdAt: item.createdAt,
    decidedAt: item.decidedAt,
    decision: item.decision,
    decidedVia: item.decidedVia,
  };
}

export function mobileApprovalEnvelope(
  scope: ApprovalQueueIdentity,
  open: readonly QueuedApproval[]
) {
  const items = open.map(mobileApproval);
  return {
    contract: APPROVAL_CONTRACT,
    workspace: scope.workspace,
    pendingCount: items.length,
    items,
  };
}
