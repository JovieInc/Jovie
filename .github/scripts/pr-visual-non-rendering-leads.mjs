// Lead search and scoring.
export const LEADS_FILES = [
  // Lead intake and batch qualification parse and score data on the server.
  'apps/web/lib/leads/buyer-signals.ts',
  'apps/web/lib/leads/public-link-observation.ts',
  'apps/web/lib/leads/public-link-page-parsers.ts',
  // JOV-17822: the lead search calls the provider and records its quota outage
  // on the server; it renders nothing. search-quota-outage.test.ts covers it.
  'apps/web/lib/leads/discovery.ts',
  'apps/web/lib/leads/google-cse.ts',
  'apps/web/lib/leads/search-quota-pause.ts',
];
