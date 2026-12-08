import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import type { ApprovalDecision } from '@/lib/approvals/contract';
import { decideQueuedProfileApproval } from '@/lib/approvals/profile-approval-decision.server';
import type { QueuedApproval } from '@/lib/approvals/queue';
import { approvalQueue } from '@/lib/approvals/queue.server';
import { dbApprovalQueueStore } from '@/lib/approvals/queue-store.server';
import { withDbSessionTx } from '@/lib/auth/session';
import { captureError } from '@/lib/error-tracking';
import {
  isNativeDecisionSupported,
  type MobileApprovalAccess,
  mobileApprovalAccess,
  mobileApprovalEnvelope,
} from '@/lib/mobile/approvals';
import { decideNativeSummerCard } from '@/lib/ovie/summer-cards.server';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals/[id]/decision';
const decisionBody = z.object({
  decision: z.enum(['approve', 'reject']),
  via: z.literal('app'),
  revision: z.string().regex(/^[a-f0-9]{32}$/u),
});

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function recorded(
  auth: MobileApprovalAccess,
  decision: ApprovalDecision,
  duplicate: boolean,
  open: readonly QueuedApproval[]
) {
  return NextResponse.json({
    decision,
    duplicate,
    observation: mobileApprovalEnvelope(auth.scope, open),
  });
}

/**
 * The app sends `{ decision, revision, via: 'app' }` for the authorized
 * workspace. Success returns `{ decision, duplicate, observation }`, where
 * observation has the list endpoint's shape. A conflict returns 409, an
 * expired source returns 410, and an unsupported source returns 403.
 */
export const POST = defineRoute(
  {
    route,
    access: mobileApprovalAccess,
    body: { schema: decisionBody, maxBodySize: 1024, redactParseErrors: true },
  },
  async ({ auth, body }, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) return errorResponse('not_found', 404);

    try {
      const item = await dbApprovalQueueStore.get(id);
      if (
        !item ||
        item.workspace !== auth.scope.workspace ||
        item.recipientUserId !== auth.scope.recipientUserId
      ) {
        return errorResponse('not_found', 404);
      }
      if (item.revision !== body.revision) {
        return errorResponse('revision_changed', 409);
      }
      if (!isNativeDecisionSupported(item)) {
        return errorResponse('decision_not_supported', 403);
      }
      if (item.state === 'decided') {
        if (item.decision !== body.decision) {
          return errorResponse('decision_conflict', 409);
        }
        // A prior request may have committed the close before consuming its event.
        await approvalQueue.refill(auth.scope);
        return recorded(
          auth,
          body.decision,
          true,
          await approvalQueue.listOpen(auth.scope)
        );
      }
      if (item.state !== 'open') return errorResponse('approval_closed', 410);

      if (item.source === 'profile-approval') {
        const result = await withDbSessionTx(
          tx =>
            decideQueuedProfileApproval(tx, {
              approvalId: item.sourceRef,
              actorUserId: auth.actorUserId,
              decision: body.decision,
              origin: { via: 'app', revision: body.revision },
            }),
          { clerkUserId: auth.actorUserId }
        );
        if (!result.ok) {
          if (result.reason === 'forbidden')
            return errorResponse('Forbidden', 403);
          // A concurrent legacy or mobile decision can win the source lock.
          const settled = await dbApprovalQueueStore.get(id);
          if (settled?.state === 'decided') {
            if (settled.decision !== body.decision) {
              return errorResponse('decision_conflict', 409);
            }
            await approvalQueue.refill(auth.scope);
            return recorded(
              auth,
              body.decision,
              true,
              await approvalQueue.listOpen(auth.scope)
            );
          }
          return errorResponse('approval_closed', 410);
        }
        await approvalQueue.refill(auth.scope);
        return recorded(
          auth,
          body.decision,
          false,
          await approvalQueue.listOpen(auth.scope)
        );
      }

      const holder = crypto.randomUUID();
      if (!(await approvalQueue.claim(id, holder))) {
        return errorResponse('approval_changed', 409);
      }
      let closed = false;
      try {
        const source = await decideNativeSummerCard({
          id: item.sourceRef,
          revision: body.revision,
          decision: body.decision,
          decidedBy: auth.actorUserId,
        });
        if (source.outcome !== 'recorded') {
          if (source.outcome === 'unsupported') {
            return errorResponse('decision_not_supported', 403);
          }
          return source.outcome === 'closed'
            ? errorResponse('approval_closed', 410)
            : errorResponse('decision_conflict', 409);
        }

        const settled = await approvalQueue.recordAction({
          itemId: id,
          decision: body.decision,
          via: body.via,
          holder,
        });
        if (settled.outcome !== 'recorded') {
          return errorResponse('approval_changed', 409);
        }
        closed = true;
        return recorded(
          auth,
          body.decision,
          source.duplicate || settled.duplicate,
          settled.open
        );
      } finally {
        if (!closed) await approvalQueue.release(id, holder);
      }
    } catch (error) {
      await captureError('Mobile approval decision failed', error, { route });
      return errorResponse('approvals_unavailable', 503);
    }
  }
);
