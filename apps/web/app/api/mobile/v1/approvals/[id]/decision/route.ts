import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  APPROVAL_DECISION_VERBS,
  approvalActionFromVerb,
  approvalDecisionForAction,
  isTraceparent,
} from '@/lib/approvals/contract';
import { decideApproval } from '@/lib/approvals/decide.server';
import { decideReleaseDraftAtSource } from '@/lib/approvals/release-draft-decision.server';
import { captureError } from '@/lib/error-tracking';
import {
  isNativeDecisionSupported,
  mobileApprovalAccess,
  mobileApprovalEnvelope,
} from '@/lib/mobile/approvals';
import { FOUNDER_APPROVAL_DECIDERS } from '@/lib/ovie/founder-approval-deciders.server';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals/[id]/decision';
const decisionBody = z.object({
  decision: z.enum(APPROVAL_DECISION_VERBS),
  via: z.literal('app'),
  revision: z.string().regex(/^[a-f0-9]{32}$/u),
  content: z
    .record(
      z.string().max(64),
      z.union([z.string().max(2000), z.number(), z.boolean()])
    )
    .nullish(),
  note: z.string().trim().min(1).max(500).nullish(),
});

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/**
 * The app sends `{ decision, revision, via: 'app' }` for the authorized
 * workspace. `decision` is an MCP elicitation action (`accept`, `decline`,
 * `cancel`) or a legacy label (`approve`, `reject`); accept may carry
 * `content` for the item's requested schema and decline a `note`. Success
 * returns `{ decision, action, duplicate, observation }`, echoing the verb
 * the caller sent as `decision`; observation has the list endpoint's shape.
 * A conflict returns 409, an expired source 410, an unsupported source or
 * answer 403. A W3C `traceparent` header joins the audit line to the run.
 */
export const POST = defineRoute(
  {
    route,
    access: mobileApprovalAccess,
    body: { schema: decisionBody, maxBodySize: 4096, redactParseErrors: true },
  },
  async (
    { auth, body, request },
    context: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) return errorResponse('not_found', 404);
    const traceparent = request.headers.get('traceparent');

    try {
      const decision = approvalDecisionForAction(
        approvalActionFromVerb(body.decision)
      );
      const result = await decideApproval(
        {
          itemId: id,
          scope: auth.scope,
          actorUserId: auth.actorUserId,
          verb: body.decision,
          revision: body.revision,
          via: body.via,
          content: body.content ?? null,
          note: body.note ?? null,
          traceparent:
            traceparent && isTraceparent(traceparent) ? traceparent : null,
        },
        {
          isSupported: item =>
            isNativeDecisionSupported(item, decision ?? undefined),
          deciders:
            auth.scope.workspace === 'customer'
              ? { 'release-draft': decideReleaseDraftAtSource }
              : FOUNDER_APPROVAL_DECIDERS,
        }
      );
      if (!result.ok) {
        return result.error === 'approval_held'
          ? NextResponse.json(
              { error: result.error, reason: result.reason },
              { status: result.status }
            )
          : errorResponse(result.error, result.status);
      }
      return NextResponse.json({
        decision: body.decision,
        action: result.action,
        duplicate: result.duplicate,
        observation: mobileApprovalEnvelope(auth.scope, result.open),
      });
    } catch (error) {
      await captureError('Mobile approval decision failed', error, { route });
      return errorResponse('approvals_unavailable', 503);
    }
  }
);
