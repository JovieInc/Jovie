import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
import { isTraceparent } from '@/lib/approvals/contract';
import { decideApproval } from '@/lib/approvals/decide.server';
import { decideReleaseDraftAtSource } from '@/lib/approvals/release-draft-decision.server';
import { RELEASE_DRAFT_SEND_CONFIRMATION } from '@/lib/approvals/release-draft-item';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

const route = '/api/approvals/[id]/decision';
const decisionBody = z.object({
  decision: z.enum(['accept', 'decline']),
  revision: z.string().regex(/^[a-f0-9]{32}$/u),
  content: z
    .object({ confirm: z.literal(RELEASE_DRAFT_SEND_CONFIRMATION) })
    .strict()
    .nullish(),
});

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE_HEADERS });
}

/**
 * The web Jovie inbox answers the signed-in artist's own release drafts here
 * through the one decide path. A held approval answers 409
 * `{ error: "approval_held", reason }`: nothing was sent and the item stays
 * open with the reason, so the page refreshes rather than retrying.
 */
export const POST = defineRoute(
  {
    route,
    access: signedInAccess(),
    body: { schema: decisionBody, maxBodySize: 1024, redactParseErrors: true },
  },
  async (
    { auth, body, request },
    context: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) return errorResponse('not_found', 404);
    const traceparent = request.headers.get('traceparent');

    try {
      const result = await decideApproval(
        {
          itemId: id,
          scope: { workspace: 'customer', recipientUserId: auth.userId },
          actorUserId: auth.userId,
          verb: body.decision,
          revision: body.revision,
          via: 'web',
          content: body.content ?? null,
          note: null,
          traceparent:
            traceparent && isTraceparent(traceparent) ? traceparent : null,
        },
        {
          isSupported: item => item.source === 'release-draft',
          deciders: { 'release-draft': decideReleaseDraftAtSource },
        }
      );
      if (!result.ok) {
        return result.error === 'approval_held'
          ? NextResponse.json(
              { error: result.error, reason: result.reason },
              { status: result.status, headers: NO_STORE_HEADERS }
            )
          : errorResponse(result.error, result.status);
      }
      return NextResponse.json(
        { action: result.action, duplicate: result.duplicate },
        { headers: NO_STORE_HEADERS }
      );
    } catch (error) {
      await captureError('Web approval decision failed', error, { route });
      return errorResponse('approvals_unavailable', 503);
    }
  }
);
