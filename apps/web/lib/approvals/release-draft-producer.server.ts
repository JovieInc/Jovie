import 'server-only';

import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { listConsentedSmsRecipientPhones } from '@/lib/db/queries/analytics';
import { workflowRuns } from '@/lib/db/schema/connectors';
import { MAX_SMS_RECIPIENTS_PER_DISPATCH } from '@/lib/release-to-revenue/distribution-delivery';
import {
  findDraftTimingHold,
  loadReleaseTiming,
} from '@/lib/release-to-revenue/draft-readiness';
import {
  RELEASE_TO_REVENUE_WORKFLOW_KIND,
  type ReleaseToRevenueRunStepOutputs,
} from '@/lib/release-to-revenue/types';
import type { ApprovalProducer, ProducedApproval } from './queue-types';
import {
  isDraftedBeforeChecks,
  isUnconfirmedSendToShow,
  projectReleaseDraft,
} from './release-draft';

async function countTextableFans(
  creatorProfileId: string
): Promise<number | null> {
  try {
    const phones = await listConsentedSmsRecipientPhones(
      creatorProfileId,
      MAX_SMS_RECIPIENTS_PER_DISPATCH
    );
    return phones.length;
  } catch {
    return null;
  }
}

/**
 * Pending release-to-revenue drafts of the artist's own runs. Nothing here
 * writes to a run: a hold found now (release gone, timing words wrong) rides
 * on the item only, and links are checked when the artist approves.
 */
export const releaseDraftProducer: ApprovalProducer = {
  source: 'release-draft',
  workspace: 'customer',
  unavailableIssue: 'Release drafts are temporarily unavailable.',
  async produce({ identity: { recipientUserId }, now }) {
    if (!z.uuid().safeParse(recipientUserId).success) return [];

    const runs = await db
      .select({ id: workflowRuns.id, stepOutputs: workflowRuns.stepOutputs })
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.kind, RELEASE_TO_REVENUE_WORKFLOW_KIND),
          eq(workflowRuns.userId, recipientUserId),
          eq(workflowRuns.status, 'waiting_for_approval')
        )
      );

    const asks: ProducedApproval[] = [];
    for (const run of runs) {
      const stepOutputs = run.stepOutputs as ReleaseToRevenueRunStepOutputs;
      // Only the artist the run was made for answers it, never a visitor.
      if (stepOutputs.designPartner?.userId !== recipientUserId) continue;

      const drafts = stepOutputs.distributionDrafts?.items ?? [];
      // A send that may have gone out stays in view, with nothing to answer.
      for (const draft of drafts) {
        if (!isUnconfirmedSendToShow(draft, now)) continue;
        asks.push(
          projectReleaseDraft({
            runId: run.id,
            releaseTitle: stepOutputs.release.title,
            draft,
            precheckHold: null,
            approxRecipients: null,
            now,
          })
        );
      }

      const pending = drafts.filter(draft => draft.status === 'pending');
      if (pending.length === 0) continue;

      const needsTiming = pending.some(
        draft => !draft.hold && !isDraftedBeforeChecks(draft)
      );
      const facts = needsTiming
        ? await loadReleaseTiming(stepOutputs, now)
        : null;
      const approxRecipients = pending.some(draft => draft.channel === 'sms')
        ? await countTextableFans(stepOutputs.designPartner.creatorProfileId)
        : null;

      for (const draft of pending) {
        asks.push(
          projectReleaseDraft({
            runId: run.id,
            releaseTitle: stepOutputs.release.title,
            draft,
            precheckHold: needsTiming
              ? findDraftTimingHold({
                  draft,
                  title: stepOutputs.release.title,
                  facts,
                  now,
                })
              : null,
            approxRecipients,
            now,
          })
        );
      }
    }
    return asks;
  },
};
