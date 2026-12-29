/**
 * Synthetic capture database (JOV-17969).
 *
 * Screenshots taken by the visual suites leave the runner, so the database
 * behind them must hold only rows a seed wrote. The workflow creates a
 * schema-only Neon branch, then `prepareSyntheticCaptureDatabase` refuses any
 * database that already holds people rows, rebuilds the schema from the
 * migrations, and stamps the public schema with a marker. Captures call
 * `assertSyntheticCaptureDatabase` and fail unless the marker is present and
 * every account is a fixture account.
 */

export const SYNTHETIC_CAPTURE_DB_MARKER = 'jovie-synthetic-capture-db/v1';

/** Tables whose rows describe people. A copied database has rows here. */
export const PEOPLE_TABLES = [
  'users',
  'creator_profiles',
  'contacts',
  'leads',
  'feedback_items',
  'waitlist_entries',
] as const;

/**
 * Accounts the seeds and the test-auth personas create. Everything they
 * write uses a jov.ie address or an example domain.
 */
const FIXTURE_EMAIL = /@(jov\.ie|(?:[a-z0-9-]+\.)*example(?:\.com)?)$/i;

export function isFixtureEmail(email: string): boolean {
  return FIXTURE_EMAIL.test(email.trim());
}

export type CaptureQuery = (
  text: string
) => Promise<ReadonlyArray<Record<string, unknown>>>;

export class SyntheticCaptureDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyntheticCaptureDatabaseError';
  }
}

async function tableExists(query: CaptureQuery, table: string) {
  const rows = await query(
    `select to_regclass('public.${table}') is not null as present`
  );
  return rows[0]?.present === true;
}

/** Tables from PEOPLE_TABLES that exist and hold at least one row. */
export async function findPopulatedPeopleTables(
  query: CaptureQuery
): Promise<string[]> {
  const populated: string[] = [];
  for (const table of PEOPLE_TABLES) {
    if (!(await tableExists(query, table))) continue;
    const rows = await query(
      `select exists (select 1 from public.${table}) as populated`
    );
    if (rows[0]?.populated === true) populated.push(table);
  }
  return populated;
}

/**
 * Refuse a database that holds people rows, then drop the copied schema so
 * the migrations rebuild it and record their own ledger. A schema-only
 * branch keeps the structure but leaves the migration ledger empty.
 */
export async function prepareSyntheticCaptureDatabase(
  query: CaptureQuery
): Promise<void> {
  const populated = await findPopulatedPeopleTables(query);
  if (populated.length > 0) {
    throw new SyntheticCaptureDatabaseError(
      `Refusing to prepare a capture database that already holds rows in: ${populated.join(', ')}. Create it as a schema-only branch.`
    );
  }
  await query('drop schema if exists drizzle cascade');
  await query('drop schema if exists public cascade');
  await query('create schema public');
  await query(`comment on schema public is '${SYNTHETIC_CAPTURE_DB_MARKER}'`);
}

/**
 * Fail unless this database was prepared for captures and every account in
 * it is a fixture account.
 */
export async function assertSyntheticCaptureDatabase(
  query: CaptureQuery
): Promise<void> {
  const marker = await query(
    "select obj_description('public'::regnamespace, 'pg_namespace') as marker"
  );
  if (marker[0]?.marker !== SYNTHETIC_CAPTURE_DB_MARKER) {
    throw new SyntheticCaptureDatabaseError(
      'This database was not prepared by prepare-synthetic-capture-db. Captures render only from a schema-only branch rebuilt with seeded rows.'
    );
  }
  const users = await query(
    'select email from public.users where email is not null'
  );
  const realAccounts = users.filter(
    row => typeof row.email === 'string' && !isFixtureEmail(row.email)
  ).length;
  if (realAccounts > 0) {
    throw new SyntheticCaptureDatabaseError(
      `${realAccounts} account(s) in the capture database are not fixture accounts.`
    );
  }
}
