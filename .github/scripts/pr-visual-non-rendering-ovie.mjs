// Ovie approval queue and design loop paths that return data, not markup.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const OVIE_DATA_FILES = [
  // JOV-16598: the durable approval queue, its store, schema, producer and
  // the decision route return data; a minute clock hook has no markup. The
  // Ovie inbox and composer dock capture separately.
  'apps/web/app/api/ovie/summer-cards/[id]/decision/route.ts',
  'apps/web/components/features/admin/hud/useNowMinute.ts',
  'apps/web/lib/approvals/__tests__/queue.test-utils.ts',
  'apps/web/lib/approvals/queue-store.server.ts',
  'apps/web/lib/approvals/queue-types.ts',
  'apps/web/lib/approvals/queue.server.ts',
  'apps/web/lib/approvals/queue.ts',
  'apps/web/lib/db/schema/approval-queue.ts',
  'apps/web/lib/ovie/summer-approval-producer.ts',
  // JOV-16727: design candidate ingest, private image route, founder access
  // policy and card contract return data or PNG bytes; no markup. The card
  // they file captures through the DecisionCard design candidate story.
  'apps/web/app/api/ovie/design-candidates/route.ts',
  'apps/web/app/api/ovie/design-candidates/[requestId]/[candidate]/[image]/route.ts',
  'apps/web/lib/api/ovie-founder-access.ts',
  'apps/web/lib/ovie/design-candidates.server.ts',
  'apps/web/lib/ovie/design-candidates.ts',
];
