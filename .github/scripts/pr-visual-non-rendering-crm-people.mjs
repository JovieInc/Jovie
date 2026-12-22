// JOV-17532: CRM people tags, the shared sourcing upsert, its admin API action
// and the side-list ratchet return data only; no page renders these modules.
// Unit suites under tests/unit/contacts and tests/unit/admin cover them.
export const CRM_PEOPLE_DATA_FILES = [
  'apps/web/app/api/admin/contacts/route.ts',
  'apps/web/lib/admin/customer-population.ts',
  'apps/web/lib/admin/tagged-people.ts',
  'apps/web/lib/contacts/people-side-lists.baseline.json',
  'apps/web/lib/contacts/people-side-lists.ts',
  'apps/web/lib/contacts/sourcing.server.ts',
  'apps/web/lib/contacts/sourcing.ts',
  'apps/web/lib/contacts/tags.ts',
  'apps/web/lib/db/schema/contacts.ts',
  'apps/web/lib/nuqs/search-params.ts',
];
