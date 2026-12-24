/**
 * Side-list detector for the people doctrine (JOV-17532,
 * canon/sources-of-truth.json domain `people`). People we may activate live in
 * `contacts`, written through `upsertSourcedPeople`. A new table with an email
 * column or a new script or skill that loads people into an outside tool
 * (Airtable, Google Sheets, HubSpot, Notion) is a side list. Known ones are
 * baselined in `people-side-lists.baseline.json`, which only shrinks.
 */

export const PEOPLE_SIDE_LIST_SCAN_ROOTS = [
  'apps/web/lib/db/schema',
  'apps/web/drizzle/growth-schema.ts',
  'apps/web/scripts',
  'apps/web/lib',
  'apps/ovie',
  'scripts',
  '.claude/skills',
  '.agents/skills',
] as const;

const SCAN_EXTENSIONS = /\.(?:md|ts|tsx|mjs|js|py)$/;
const SCAN_EXCLUDES =
  /(?:^|\/)(?:node_modules|tests?|__tests__|fixtures?)\/|\.(?:test|spec|stories)\./;
const EMAIL_COLUMN = /\b(?:text|varchar|citext)\(\s*'[a-z_]*email[a-z_]*'/;
const EXTERNAL_TOOL =
  /airtable|google ?sheets|spreadsheets\.google|hubspot|api\.notion|notion\.so/i;
const PEOPLE_NOUN =
  /\b(?:investors?|prospects?|founders?|longlist|outreach)\b/i;

export function isPeopleSideListScanPath(path: string): boolean {
  return SCAN_EXTENSIONS.test(path) && !SCAN_EXCLUDES.test(path);
}

/** Table names declared with an email-like column in one schema source. */
export function tablesWithEmailColumns(source: string): string[] {
  const tables: string[] = [];
  const parts = source.split(/\bpgTable\(/).slice(1);
  for (const part of parts) {
    const name = /^\s*'([a-z0-9_]+)'/.exec(part)?.[1];
    if (name && EMAIL_COLUMN.test(part)) tables.push(name);
  }
  return tables;
}

/** True when a script or skill loads people into an outside tool. */
export function writesPeopleToExternalList(source: string): boolean {
  return EXTERNAL_TOOL.test(source) && PEOPLE_NOUN.test(source);
}
