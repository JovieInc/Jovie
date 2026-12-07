import 'server-only';

import type { AccessPolicy } from '@/lib/api/route-pipeline';
import {
  APPROVAL_CONTRACT,
  type ApprovalDecision,
  type ApprovalItem,
} from '@/lib/approvals/contract';
import {
  type ApprovalQueueIdentity,
  OVIE_FOUNDER_QUEUE,
  type QueuedApproval,
} from '@/lib/approvals/queue';
import { privacyErrorResponse } from '@/lib/ovie/privacy-lock/access';
import { assertOviePrivacyUnlocked } from '@/lib/ovie/privacy-lock/server';
import { supportsNativeSummerDecision } from '@/lib/ovie/summer-card-decision-policy';
import {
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

export function isNativeDecisionSupported(item: QueuedApproval): boolean {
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
  readonly availableDecisions: readonly ApprovalDecision[];
} {
  return {
    contract: item.contract,
    id: item.id,
    recipientUserId: item.recipientUserId,
    workspace: item.workspace,
    source: item.source,
    sourceRef: item.sourceRef,
    revision: item.revision,
    dedupeKey: item.dedupeKey,
    title: item.title,
    recommendation: item.recommendation,
    facts: item.facts,
    risk: item.risk,
    screenshotUrl: item.screenshotUrl,
    protectedScreenshotPath: protectedScreenshotPath(item),
    availableDecisions: isNativeDecisionSupported(item)
      ? ['approve', 'reject']
      : [],
    deepLink: item.deepLink,
    decisionDefault: item.decisionDefault,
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
