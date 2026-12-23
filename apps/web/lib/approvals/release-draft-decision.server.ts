import 'server-only';

import {
  approveDistributionDraft,
  listDistributionDraftsForRun,
  rejectDistributionDraft,
} from '@/lib/release-to-revenue/distribution-drafts';
import type { ApprovalSourceDecider } from './decide.server';
import { isDraftedBeforeChecks } from './release-draft';
import { parseReleaseDraftSourceRef } from './release-draft-item';

const DECIDED_STATUS = { approve: 'approved', reject: 'rejected' } as const;

/**
 * Applies an inbox answer through the draft's own decide path, so every send
 * still passes its link and timing check. A held approval sends nothing and
 * leaves the draft pending with the reason.
 */
export const decideReleaseDraftAtSource: ApprovalSourceDecider = async ({
  id,
  decision,
  decidedBy,
}) => {
  const ref = parseReleaseDraftSourceRef(id);
  if (!ref) return { outcome: 'closed' };
  const input = { ...ref, userId: decidedBy };
  const findDraft = async () =>
    (await listDistributionDraftsForRun(input))?.items.find(
      item => item.id === ref.draftId
    ) ?? null;

  if (decision === 'approve') {
    const draft = await findDraft();
    if (!draft) return { outcome: 'closed' };
    if (isDraftedBeforeChecks(draft)) return { outcome: 'unsupported' };
  }

  const result =
    decision === 'approve'
      ? await approveDistributionDraft(input)
      : await rejectDistributionDraft(input);
  if (result.ok) return { outcome: 'recorded', duplicate: false };
  if (result.code === 'held') {
    return { outcome: 'held', reason: result.hold.reason };
  }
  if (result.code === 'already-decided') {
    // A second tap, or the releases page answered first.
    const draft = await findDraft();
    return draft?.status === DECIDED_STATUS[decision]
      ? { outcome: 'recorded', duplicate: true }
      : { outcome: 'conflict' };
  }
  if (result.code === 'invalid-state') return { outcome: 'conflict' };
  return { outcome: 'closed' };
};
