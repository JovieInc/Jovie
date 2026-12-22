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
];
