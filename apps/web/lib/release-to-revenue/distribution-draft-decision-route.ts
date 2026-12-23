import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth/require-auth';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import type { DecideDistributionDraftResult } from '@/lib/release-to-revenue/distribution-drafts';
import { logger } from '@/lib/utils/logger';

interface DistributionDraftDecisionInput {
  readonly runId: string;
  readonly draftId: string;
  readonly userId: string;
}

type DecideDistributionDraftFn = (
  input: DistributionDraftDecisionInput
) => Promise<DecideDistributionDraftResult>;

function statusForDecideCode(
  code: Extract<DecideDistributionDraftResult, { ok: false }>['code']
): number {
  if (code === 'not-found' || code === 'draft-not-found') {
    return 404;
  }

  if (code === 'already-decided' || code === 'held') {
    return 409;
  }

  return 400;
}

export async function handleDistributionDraftDecision(input: {
  readonly runId: string;
  readonly draftId: string;
  readonly decide: DecideDistributionDraftFn;
  readonly route: string;
  readonly actionLabel: 'approve' | 'reject';
  /** An error code when this decision is not allowed for the draft. */
  readonly refuse?: (
    input: DistributionDraftDecisionInput
  ) => Promise<string | null>;
  /** Runs after a recorded decision; a failure here never fails the answer. */
  readonly onDecided?: (input: DistributionDraftDecisionInput) => Promise<void>;
}) {
  const { userId, error } = await requireAuth();
  if (error) {
    return error;
  }

  const decisionInput = {
    runId: input.runId,
    draftId: input.draftId,
    userId,
  };

  try {
    const refusal = await input.refuse?.(decisionInput);
    if (refusal) {
      return NextResponse.json(
        { error: refusal },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const result = await input.decide(decisionInput);

    if (!result.ok) {
      return NextResponse.json(
        result.code === 'held'
          ? {
              error: result.code,
              reason: result.hold.reason,
              draft: result.draft,
              runStatus: result.runStatus,
            }
          : { error: result.code },
        { status: statusForDecideCode(result.code), headers: NO_STORE_HEADERS }
      );
    }

    await input
      .onDecided?.(decisionInput)
      .catch(error =>
        logger.warn(
          `[release-to-revenue/drafts/${input.actionLabel}] inbox close failed`,
          error
        )
      );

    return NextResponse.json(
      {
        ok: true,
        draft: result.draft,
        runStatus: result.runStatus,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    logger.error(
      `[release-to-revenue/drafts/${input.actionLabel}] failed`,
      err
    );
    await captureError(
      `release-to-revenue draft ${input.actionLabel} failed`,
      err,
      {
        route: input.route,
        runId: input.runId,
        draftId: input.draftId,
      }
    );
    return NextResponse.json(
      { error: 'internal-error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
