import { NextResponse } from 'next/server';
import {
  type AccessPolicy,
  defineRoute,
  type RouteHandlerInput,
} from '@/lib/api/route-pipeline';
import { APPROVAL_CONTRACT, type ApprovalItem } from '@/lib/approvals/contract';
import {
  type ApprovalQueueIdentity,
  OVIE_FOUNDER_QUEUE,
  type QueuedApproval,
} from '@/lib/approvals/queue';
import { dbApprovalQueueStore } from '@/lib/approvals/queue-store.server';
import { captureError } from '@/lib/error-tracking';
import { resolveMobileReadyProfile } from '@/lib/mobile/ready-profile-route';
import { authorizeMobileWorkspace } from '@/lib/mobile/workspace';
import { privacyErrorResponse } from '@/lib/ovie/privacy-lock/access';
import { assertOviePrivacyUnlocked } from '@/lib/ovie/privacy-lock/server';
import {
  summerBuyerScreenshotHref,
  summerBuyerScreenshotSchema,
} from '@/lib/ovie/summer-cards';
import { authorizeFounderSummerUser } from '@/lib/ovie/summer-founder-auth';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals';

function deny(error: string, status: number) {
  return { ok: false as const, status, body: { error } };
}

function protectedScreenshotPath(item: QueuedApproval): string | null {
  if (item.workspace !== 'ov' || item.source !== 'summer') return null;
  if (!item.payload || typeof item.payload !== 'object') return null;
  const capture = summerBuyerScreenshotSchema.safeParse(
    (item.payload as { buyerScreenshot?: unknown }).buyerScreenshot
  );
  return capture.success ? summerBuyerScreenshotHref(capture.data) : null;
}

/** Keep producer payloads and queue bookkeeping server-side. */
function mobileApproval(item: QueuedApproval): ApprovalItem & {
  readonly protectedScreenshotPath: string | null;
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
    deepLink: item.deepLink,
    decisionDefault: item.decisionDefault,
    state: item.state,
    createdAt: item.createdAt,
    decidedAt: item.decidedAt,
    decision: item.decision,
    decidedVia: item.decidedVia,
  };
}

const mobileApprovalAccess: AccessPolicy<ApprovalQueueIdentity> = {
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
      auth:
        workspace === 'ov'
          ? OVIE_FOUNDER_QUEUE
          : { workspace, recipientUserId },
    };
  },
};

/** v1 mobile list envelope: contract, workspace, pendingCount, and ApprovalItem[]. */
async function listApprovals({
  auth,
  responseHeaders,
}: RouteHandlerInput<ApprovalQueueIdentity>) {
  try {
    const items = (await dbApprovalQueueStore.listOpen(auth)).map(
      mobileApproval
    );
    return NextResponse.json(
      {
        contract: APPROVAL_CONTRACT,
        workspace: auth.workspace,
        pendingCount: items.length,
        items,
      },
      { headers: responseHeaders }
    );
  } catch (error) {
    await captureError('Mobile approvals list failed', error, { route });
    return NextResponse.json(
      { error: 'Approvals unavailable' },
      { status: 503, headers: responseHeaders }
    );
  }
}

export const GET = defineRoute(
  { route, access: mobileApprovalAccess },
  listApprovals
);
