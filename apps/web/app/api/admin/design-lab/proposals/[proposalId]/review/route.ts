import 'server-only';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { reviewDesignProposal } from '@/lib/agent-os/design-lab/review';
import { DesignProposalReviewRequestSchema } from '@/lib/agent-os/design-lab/types';
import { PASSKEY_STEP_UP_REQUIRED } from '@/lib/auth/passkey-step-up-denial';
import { captureError } from '@/lib/error-tracking';
import { getOvieOperatorEntitlements } from '@/lib/ovie/privacy-lock/access';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const ProposalParamsSchema = z.object({
  proposalId: z.string().trim().min(1).max(120),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ proposalId: string }> }
): Promise<Response> {
  try {
    const entitlements = await getOvieOperatorEntitlements({
      session: 'fresh',
    });
    if (!entitlements.isAuthenticated) {
      return NextResponse.json(
        {
          error: 'Sign in to Ovie to review Taste Inbox proposals.',
          code: 'ovie_taste_inbox_unauthorized',
          action: 'sign_in',
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (!entitlements.isAdmin) {
      return NextResponse.json(
        {
          error:
            'Reverify with an admin Ovie account to review Taste Inbox proposals.',
          code: entitlements.passkeyStepUpRequired
            ? PASSKEY_STEP_UP_REQUIRED.code
            : 'ovie_taste_inbox_forbidden',
          action: 'reverify_admin',
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const params = ProposalParamsSchema.parse(await context.params);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsedBody = DesignProposalReviewRequestSchema.parse(body);
    const reviewer =
      entitlements.email ?? entitlements.userId ?? 'admin@jovie.local';

    const result = await reviewDesignProposal({
      dayBucket: parsedBody.dayBucket,
      proposalId: params.proposalId,
      decision: parsedBody.decision,
      notes: parsedBody.notes ?? null,
      reviewer,
    });

    return NextResponse.json(
      {
        ok: true,
        result,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: 'Invalid design proposal review request',
          issues: error.issues,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (error instanceof Error) {
      if (error.message === 'Design proposal not found.') {
        return NextResponse.json(
          { error: error.message },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      if (error.message === 'Design proposal has already been reviewed.') {
        return NextResponse.json(
          { error: error.message, code: 'already_reviewed' },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
    }

    logger.error(
      '[api/admin/design-lab/proposals/[proposalId]/review] Review failed',
      error
    );
    await captureError('Design Lab proposal review failed', error, {
      route: '/api/admin/design-lab/proposals/[proposalId]/review',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Failed to review design proposal' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
