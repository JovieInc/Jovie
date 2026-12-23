import 'server-only';

import {
  approveDistributionDraft,
  listDistributionDraftsForRun,
  rejectDistributionDraft,
} from '@/lib/release-to-revenue/distribution-drafts';
import type { ApprovalSourceDecider } from './decide.server';
import { isDraftedBeforeChecks } from './release-draft';
import { parseReleaseDraftSourceRef } from './release-draft-item';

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

  if (decision === 'approve') {
    const drafts = await listDistributionDraftsForRun(input);
    const draft = drafts?.items.find(item => item.id === ref.draftId);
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
  if (result.code === 'invalid-state') return { outcome: 'conflict' };
  return { outcome: 'closed' };
};
