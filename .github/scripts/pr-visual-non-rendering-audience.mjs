// Audience data scoping: tenant predicates and event writers emit no markup.
export const AUDIENCE_DATA_FILES = [
  // JSON click intake writes analytics rows; the route suite proves the response.
  'apps/web/app/api/audience/click/route.ts',
  // Data-scoping helper: a Drizzle predicate, no markup.
  'apps/web/lib/audience/member-scope.ts',
  // Data-scoping writer: updates a row, no markup.
  'apps/web/lib/audience/record-audience-event.ts',
];
