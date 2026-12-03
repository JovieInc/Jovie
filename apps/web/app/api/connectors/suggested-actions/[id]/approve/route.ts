/**
 * POST /api/connectors/suggested-actions/[id]/approve
 *
 * CAS-only approve endpoint.
 * Atomically transitions suggested_actions row: pending → approved.
 * On success, executable connector actions insert a workflow_runs row.
 * Brand-deal buyer approvals are decision-only: they authorize internal
 * campaign preparation and never enter the calendar executor.
 *
 * Design: The CAS update and workflow_runs insert are two sequential writes.
 * db.transaction() is forbidden per .claude/rules/db.md; transactional atomicity
 * is handled at the application layer. On a CAS miss,
 * recoverOrphanedApprovedAction returns 200 when it enqueues or finds an existing
 * workflow run, 404 when the action is not found, and 409 for other decided rows.
 * The frequent reconciliation job also enqueues approved rows that have no run.
 */

import { and, eq } from 'drizzle-orm';
import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { CACHE_TAGS } from '@/lib/cache/tags';
import { recordInboxDecision } from '@/lib/connectors/inbox-decision';
import {
  approveProfileAction,
  ProfileActionError,
} from '@/lib/connectors/profile-action-store';
import { resolveSuggestedActionDispatch } from '@/lib/connectors/suggested-action-dispatch';
import {
  SOCIAL_REPLY_DRAFT_KIND,
  YOUTUBE_THUMBNAIL_CANDIDATE_KIND,
} from '@/lib/connectors/suggested-action-kinds';
import {
  enqueueApprovedActionWorkflow,
  recoverOrphanedApprovedAction,
} from '@/lib/connectors/workflows/reconcile-orphaned-approved-actions';
import { db } from '@/lib/db';
import { isInvalidUuidInput } from '@/lib/db/invalid-uuid-input';
import { suggestedActions } from '@/lib/db/schema/connectors';
import { captureError } from '@/lib/error-tracking';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { logger } from '@/lib/utils/logger';
import {
  reconcileThumbnailCandidateDecision,
  YouTubeThumbnailDecisionError,
} from '@/lib/youtube-library';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function reconcileYoutubeApproval(input: {
  readonly id: string;
  readonly userId: string;
  readonly payload: unknown;
  readonly approvedAt?: Date;
}) {
  try {
    return await reconcileThumbnailCandidateDecision({
      suggestedActionId: input.id,
      userId: input.userId,
      payload: input.payload,
      decision: 'approved',
      decidedAt: input.approvedAt,
    });
  } catch (error) {
    if (error instanceof YouTubeThumbnailDecisionError) {
      return NextResponse.json(
        { error: error.code },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    throw error;
  }
}

export async function POST(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const { userId, error } = await requireAuth();
  if (error) return error;

  try {
    const [candidate] = await db
      .select({
        kind: suggestedActions.kind,
        payload: suggestedActions.payload,
        signalType: suggestedActions.signalType,
      })
      .from(suggestedActions)
      .where(
        and(eq(suggestedActions.id, id), eq(suggestedActions.userId, userId))
      )
      .limit(1);

    if (!candidate) {
      return NextResponse.json(
        { error: 'not-found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const dispatch = resolveSuggestedActionDispatch(candidate);
    if (dispatch.mode === 'invalid') {
      return NextResponse.json(
        { error: dispatch.error },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    if (dispatch.mode === 'profile-consent') {
      const confirmation: unknown = await request.json().catch(() => null);
      const receipt = await approveProfileAction({ id, userId, confirmation });
      revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');
      return NextResponse.json(
        { ok: true, ...receipt },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
    if (dispatch.mode === 'workflow-capture') {
      return NextResponse.json(
        { error: 'workflow-capture-use-record' },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    if (dispatch.mode === 'next-step-only') {
      return NextResponse.json(
        { error: 'report-use-next-step' },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const approvedAt = new Date();
    // CAS transition: pending → approved (WHERE status='pending' AND userId=:userId)
    // Also return payload so we can include eventPayload in the workflow_runs row.
    const updated = await db
      .update(suggestedActions)
      .set({
        status: 'approved',
        approvedAt,
      })
      .where(
        and(
          eq(suggestedActions.id, id),
          eq(suggestedActions.userId, userId),
          eq(suggestedActions.status, 'pending')
        )
      )
      .returning({
        id: suggestedActions.id,
        payload: suggestedActions.payload,
        kind: suggestedActions.kind,
        signalType: suggestedActions.signalType,
      });

    if (updated.length === 0) {
      const recovery = await recoverOrphanedApprovedAction({
        approvalId: id,
        userId,
      });

      if (recovery === 'decision-only') {
        if (candidate.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND) {
          const receipt = await reconcileYoutubeApproval({
            id,
            userId,
            payload: candidate.payload,
          });
          if (receipt instanceof NextResponse) return receipt;
        }
        revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');
        return NextResponse.json(
          {
            ok: true,
            approvalId: id,
            status:
              dispatch.mode === 'decision-only' &&
              dispatch.family === 'social-reply'
                ? 'approved-for-send'
                : dispatch.mode === 'decision-only' &&
                    dispatch.family === 'youtube-thumbnail'
                  ? candidate.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND
                    ? 'approved-publication-blocked'
                    : 'approved-for-generation'
                  : 'approved-for-preparation',
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }

      if (recovery === 'invalid-decision-only') {
        await db
          .update(suggestedActions)
          .set({ status: 'failed' })
          .where(
            and(
              eq(suggestedActions.id, id),
              eq(suggestedActions.userId, userId),
              eq(suggestedActions.status, 'approved')
            )
          );
        revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');
        return NextResponse.json(
          { error: 'brand-deal-evidence-unverified' },
          { status: 422, headers: NO_STORE_HEADERS }
        );
      }

      if (recovery === 'invalid-action') {
        return NextResponse.json(
          { error: 'unsupported-or-invalid-action' },
          { status: 422, headers: NO_STORE_HEADERS }
        );
      }

      if (recovery === 'non-executable') {
        return NextResponse.json(
          { error: 'action-requires-dedicated-handler' },
          { status: 422, headers: NO_STORE_HEADERS }
        );
      }

      if (recovery === 'enqueued' || recovery === 'already-queued') {
        revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');
        return NextResponse.json(
          {
            ok: true,
            approvalId: id,
            status:
              recovery === 'enqueued'
                ? 'approved-recovered'
                : 'approved-pending-enqueue',
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }

      if (recovery === 'not-found') {
        return NextResponse.json(
          { error: 'not-found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      // 0 rows returned = CAS missed (already decided or not found)
      return NextResponse.json(
        { error: 'already-decided' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const approvedKind = updated[0].kind;

    if (dispatch.mode === 'decision-only') {
      if (candidate.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND) {
        const receipt = await reconcileYoutubeApproval({
          id,
          userId,
          payload: candidate.payload,
          approvedAt,
        });
        if (receipt instanceof NextResponse) return receipt;
      }
      logger.info('[approve] decision-only suggested_action approved', {
        approvalId: id,
        userId,
        family: dispatch.family,
      });
      scheduleAfter(() =>
        recordInboxDecision({
          suggestedActionId: id,
          userId,
          verdict: 'approved',
          cardKind: approvedKind,
          ...(approvedKind === SOCIAL_REPLY_DRAFT_KIND
            ? { cardPayload: updated[0].payload }
            : {}),
          surface: 'opportunity-inbox',
        })
      );
      revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');

      return NextResponse.json(
        {
          ok: true,
          approvalId: id,
          status:
            dispatch.family === 'social-reply'
              ? 'approved-for-send'
              : dispatch.family === 'brand-deal'
                ? 'approved-for-preparation'
                : candidate.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND
                  ? 'approved-publication-blocked'
                  : 'approved-for-generation',
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const enqueueResult = await enqueueApprovedActionWorkflow({
      userId,
      approvalId: id,
      eventPayload: dispatch.eventPayload,
    });

    logger.info('[approve] suggested_action approved, workflow_run queued', {
      approvalId: id,
      userId,
      enqueueResult,
    });

    // Taste writeback (JOV-3934) — non-blocking. userId is already users.id.
    scheduleAfter(() =>
      recordInboxDecision({
        suggestedActionId: id,
        userId,
        verdict: 'approved',
        cardKind: updated[0]?.kind ?? null,
        surface: 'opportunity-inbox',
      })
    );
    revalidateTag(CACHE_TAGS.DASHBOARD_DATA, 'max');

    return NextResponse.json(
      { ok: true, approvalId: id },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof ProfileActionError) {
      return NextResponse.json(
        { error: err.code, requiresNewPreview: err.status === 409 },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    if (isInvalidUuidInput(err)) {
      return NextResponse.json(
        { error: 'not-found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    logger.error('[approve] Failed to approve suggested_action', err);
    await captureError('suggest-action approve failed', err, {
      route: '/api/connectors/suggested-actions/[id]/approve',
      approvalId: id,
    });
    return NextResponse.json(
      { error: 'internal-error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
