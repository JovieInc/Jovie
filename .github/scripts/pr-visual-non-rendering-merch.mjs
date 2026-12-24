// Merch generation and source data.
export const MERCH_FILES = [
  // Merch phrase choice: wearability scoring, catalog source candidates and the
  // chat tool that picks one. No component; the shirt mockups are attached to
  // the PR as evidence instead.
  'apps/web/lib/chat/tools/merch-tools.ts',
  'apps/web/lib/merch/phrase-wearability.ts',
  'apps/web/lib/merch/source-candidates.ts',
  // Server-only generation, receipt logging, and Printful persistence.
  // Merch cards that display the results retain their own visual routing.
  'apps/web/lib/merch/design-generation.ts',
  'apps/web/lib/merch/generation-receipts.ts',
  'apps/web/lib/merch/mockup-enrichment.ts',
  // Merch rights check (JOV-16107): the publish gate, the artist's confirm
  // route, its schema and the mutation that calls it. The chat merch carousel
  // that shows the attestation keeps its own capture, tests and story.
  'apps/web/app/api/chat/confirm-merch-action/route.ts',
  'apps/web/lib/db/schema/merch-rights.ts',
  'apps/web/lib/merch/concept-contract.ts',
  'apps/web/lib/merch/content-contract.ts',
  'apps/web/lib/merch/publish-gate.ts',
  'apps/web/lib/merch/rights-check.ts',
  'apps/web/lib/merch/safety.ts',
  'apps/web/lib/merch/service.ts',
  'apps/web/lib/merch/types.ts',
  'apps/web/lib/queries/useConfirmChatMerchActionMutation.ts',
];
