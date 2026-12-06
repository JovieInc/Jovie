export const APPROVAL_DATA_FILES = [
  // JOV-16658: approval inbox contract: types, dedupe hash and APNs payloads;
  // no markup. contract.test.ts proves it; inbox UIs capture separately.
  'apps/web/lib/approvals/contract.ts',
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
  'apps/web/lib/ovie/shipping-state/live.ts',
  'apps/web/lib/ovie/summer-company.server.ts',
  'apps/web/lib/ovie/summer-founder-cohort.server.ts',
  'apps/web/lib/proof-stats/queries.server.ts',
];
