// Release draft approvals (JOV-17922): the decision routes, queue producer and
// decide adapters return JSON or data without markup. The inbox card and its
// stories carry the visual check.
export const APPROVALS_RELEASE_DRAFT_FILES = [
  'apps/web/app/api/approvals/[id]/decision/route.ts',
  'apps/web/app/api/release-to-revenue/runs/[runId]/drafts/[draftId]/approve/route.ts',
  'apps/web/app/api/release-to-revenue/runs/[runId]/drafts/[draftId]/reject/route.ts',
  'apps/web/lib/approvals/release-draft-decision.server.ts',
  'apps/web/lib/approvals/release-draft-inbox.server.ts',
  'apps/web/lib/approvals/release-draft-producer.server.ts',
  'apps/web/lib/approvals/release-draft.ts',
  'apps/web/lib/release-to-revenue/distribution-delivery.ts',
];
