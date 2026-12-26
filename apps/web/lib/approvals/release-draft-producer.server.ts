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
  type ReleaseDistributionDraft,
  type ReleaseToRevenueRunStepOutputs,
} from '@/lib/release-to-revenue/types';
import type { ApprovalProducer, ProducedApproval } from './queue-types';
import {
  isDraftedBeforeChecks,
  isUnconfirmedSendToShow,
  PLATFORM_NAMES,
  projectReleaseDraft,
} from './release-draft';
import type { ManualDraft } from './release-draft-item';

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

export async function loadReleaseDrafts(
  recipientUserId: string,
  now: Date,
  profileId?: string
) {
  const asks: ProducedApproval[] = [];
  const manual = new Map<string, ManualDraft[]>();
  const waiting = new Set<string>();
  const runIds = new Set<string>();
  const result = { asks, manual, waiting, runIds };
  if (!z.uuid().safeParse(recipientUserId).success) return result;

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

  const latest = new Map<
    string,
    {
      runId: string;
      outputs: ReleaseToRevenueRunStepOutputs;
      draft: ReleaseDistributionDraft;
    }
  >();
  for (const run of runs) {
    const stepOutputs = run.stepOutputs as ReleaseToRevenueRunStepOutputs;
    const partner = stepOutputs?.designPartner;
    if (
      partner?.userId !== recipientUserId ||
      (profileId && partner.creatorProfileId !== profileId)
    )
      continue;
    runIds.add(run.id);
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

    for (const draft of drafts) {
      if (draft.status !== 'pending' || !draft.body.trim()) continue;
      const key = JSON.stringify([
        partner.creatorProfileId,
        stepOutputs.releaseId ??
          stepOutputs.distributionDrafts?.releaseLink ??
          run.id,
        draft.platform,
      ]);
      const previous = latest.get(key);
      if (
        !previous ||
        draft.createdAt > previous.draft.createdAt ||
        (draft.createdAt === previous.draft.createdAt &&
          draft.id > previous.draft.id)
      ) {
        latest.set(key, { runId: run.id, outputs: stepOutputs, draft });
      }
    }
  }
  const counts = new Map<string, number | null>();
  for (const { runId, outputs, draft } of latest.values()) {
    const owner = outputs.designPartner.creatorProfileId;
    const sms = draft.platform === 'sms' && draft.channel === 'sms';
    if (sms && !counts.has(owner))
      counts.set(owner, await countTextableFans(owner));
    const approxRecipients = counts.get(owner) ?? null;
    const reason = !sms
      ? 'Copy this draft to post it yourself.'
      : approxRecipients === null
        ? "We couldn't count the fans who agreed to get texts."
        : approxRecipients === 0
          ? 'No fans have agreed to get texts yet.'
          : isDraftedBeforeChecks(draft)
            ? 'Check the links and release date before using this draft.'
            : null;
    if (reason) {
      if (outputs.releaseId) {
        const list = manual.get(outputs.releaseId) ?? [];
        list.push({
          platform: PLATFORM_NAMES[draft.platform],
          body: draft.body,
          reason,
        });
        manual.set(outputs.releaseId, list);
      }
      continue;
    }
    const precheckHold = draft.hold
      ? null
      : findDraftTimingHold({
          draft,
          title: outputs.release.title,
          facts: await loadReleaseTiming(outputs, now),
          now,
        });
    asks.push(
      projectReleaseDraft({
        runId,
        releaseTitle: outputs.release.title,
        draft,
        precheckHold,
        approxRecipients,
        now,
      })
    );
    waiting.add(runId);
  }
  return result;
}

export const releaseDraftProducer: ApprovalProducer = {
  source: 'release-draft',
  workspace: 'customer',
  unavailableIssue: 'Release drafts are temporarily unavailable.',
  async produce({ identity, now }) {
    return (await loadReleaseDrafts(identity.recipientUserId, now)).asks;
  },
};
