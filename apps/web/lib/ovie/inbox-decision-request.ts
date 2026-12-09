import type { InboxDecisionTarget } from './inbox';

/** Build requests only for known adapters; a case never grants action authority. */
export function inboxDecisionRequest(
  target: InboxDecisionTarget,
  decision: 'approve' | 'reject' | 'modify',
  notes: string,
  actionId: string
) {
  // Swipe-binary decisions (Tim, Ovie inbox model): rejecting a Summer card,
  // design proposal or visual change needs no typed reason; Discuss carries
  // opinions. Certification still records why evidence was refused.
  if (
    decision !== 'approve' &&
    target.kind === 'certification' &&
    !notes.trim()
  )
    throw new Error('Add a reason or requested changes.');
  switch (target.kind) {
    case 'linear':
      // Approve carries the chosen option (or nothing for "Mark done"); a
      // written reply is the answer itself. Both close the issue after
      // recording the answer as a comment the asker reads back.
      return {
        url: '/api/admin/hud/tim-actions',
        body: notes.trim()
          ? { issueId: target.id, answer: notes.trim() }
          : { issueId: target.id },
      };
    case 'visual':
      if (decision === 'modify')
        throw new Error('Reject with notes to request changes.');
      return {
        url: `/api/admin/hud/visual-qa/${encodeURIComponent(target.id)}/review`,
        body: {
          surfaceId: target.surfaceId,
          decision: decision === 'approve' ? 'accepted' : 'rejected',
          notes: notes.trim() || undefined,
        },
      };
    case 'design':
      if (decision === 'modify')
        throw new Error('Reject with notes to request changes.');
      return {
        url: `/api/admin/design-lab/proposals/${encodeURIComponent(target.id)}/review`,
        body: {
          dayBucket: target.dayBucket,
          decision:
            decision === 'reject'
              ? 'no'
              : notes.trim()
                ? 'yes-with-notes'
                : 'yes',
          notes: notes.trim() || null,
        },
      };
    case 'summer':
      if (decision === 'modify')
        throw new Error('Request changes by rejecting with a comment.');
      return {
        url: `/api/ovie/summer-cards/${encodeURIComponent(target.id)}/decision`,
        body: {
          decision,
          comment: (target.buyerCheck ? notes : notes.trim()) || undefined,
        },
      };
    case 'certification':
      return {
        url: '/api/ovie/certifications/decisions',
        body: {
          rowId: target.id,
          evidenceDigest: target.evidenceDigest,
          decision:
            decision === 'approve'
              ? 'approved'
              : decision === 'reject'
                ? 'rejected'
                : 'changes_requested',
          notes: notes.trim() || null,
          actionId,
        },
      };
  }
}
