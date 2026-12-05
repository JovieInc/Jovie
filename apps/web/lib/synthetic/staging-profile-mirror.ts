import { TEST_PROFILE_DIRECT_URL_EXEMPT_HANDLES } from '@/lib/profile/test-profile-policy';

/**
 * Staging profile mirror (Tim, 2026-12-05: "Just me and some test users is
 * fine"). Staging runs on its own schema-only Neon branch (JOV-9959), so no
 * real profile exists there and /tim 404s. This copies an explicit allowlist
 * of profiles (Tim's own and the durable test/canary handles) from
 * production into staging every night. Nothing else from production is ever
 * read into staging: the walk starts at the allowlisted handles and follows
 * only the public profile tables below.
 *
 * This module is pure (no database): the planner works on rows and foreign
 * key metadata so the scripts can read from one database and write to
 * another with only one credential at a time.
 */

export const STAGING_PROFILE_MIRROR_SCHEMA = 'jovie.staging-profile-mirror/v1';

/** Profiles staging reconciles itself (staging-release-fixture-reconcile). */
const STAGING_OWNED_HANDLES: ReadonlySet<string> = new Set([
  'jovie-crawl-fixture',
]);

export const STAGING_PROFILE_MIRROR_HANDLES: readonly string[] = Object.freeze([
  'tim',
  ...TEST_PROFILE_DIRECT_URL_EXEMPT_HANDLES.filter(
    handle => !STAGING_OWNED_HANDLES.has(handle)
  ),
]);

export const ROOT_TABLE = 'creator_profiles';

/** Tables whose rows own children that should come along. */
export const OWNER_TABLES: ReadonlySet<string> = new Set([
  'creator_profiles',
  'discog_releases',
  'discog_recordings',
  'discog_tracks',
]);

/** Public profile content copied when it hangs off an owned row. */
export const CHILD_TABLES: readonly string[] = Object.freeze([
  'social_links',
  'profile_photos',
  'creator_profile_attributes',
  'discog_releases',
  'discog_recordings',
  'discog_tracks',
  'discog_release_tracks',
  'provider_links',
  'smart_link_targets',
  'content_slug_redirects',
  'release_artists',
  'track_artists',
  'recording_artists',
  'tour_dates',
  // A release is public only with an approved, visible library status.
  'library_asset_approval_statuses',
]);

/**
 * Tables fetched only when a copied row points at them. Other profiles are
 * deliberately absent: a reference to someone else's profile is cleared (or
 * the row is left out) instead of copying their data.
 */
export const PARENT_TABLES: ReadonlySet<string> = new Set([
  'users',
  'artists',
  'providers',
]);

/**
 * Unique catalog ids that staging may already hold under its own row id
 * (fixtures, crawls). A mirrored row matching one maps onto staging's row.
 */
export const ARTIST_NATURAL_KEYS: readonly string[] = Object.freeze([
  'spotify_id',
  'apple_music_id',
  'musicbrainz_id',
  'deezer_id',
]);

/**
 * Credentials and live-billing identifiers never leave production. Cleared
 * by exact column name, in every table.
 */
export const SCRUBBED_COLUMNS: ReadonlySet<string> = new Set([
  'clerk_id',
  'better_auth_user_id',
  'stripe_customer_id',
  'stripe_subscription_id',
  'stripe_price_id',
  'stripe_account_id',
  'stripe_payout_email',
  'referred_by_code',
  'claim_token',
  'claim_token_expires_at',
  'bandsintown_api_key',
]);

export const MAX_ROWS_PER_TABLE = 20_000;

export type MirrorRow = Record<string, unknown>;

export interface ForeignKey {
  readonly table: string;
  readonly column: string;
  readonly notNull: boolean;
  readonly parentTable: string;
  readonly parentColumn: string;
}

export interface MirrorTable {
  readonly primaryKey: readonly string[];
  readonly rows: MirrorRow[];
}

export interface MirrorSnapshot {
  readonly schema: typeof STAGING_PROFILE_MIRROR_SCHEMA;
  readonly observedAt: string;
  readonly handles: readonly string[];
  readonly missingHandles: readonly string[];
  readonly tables: Record<string, MirrorTable>;
}

export function rowKey(row: MirrorRow, primaryKey: readonly string[]): string {
  return JSON.stringify(primaryKey.map(column => row[column] ?? null));
}

export function scrubRow(row: MirrorRow): MirrorRow {
  const out: MirrorRow = {};
  for (const [column, value] of Object.entries(row)) {
    out[column] = SCRUBBED_COLUMNS.has(column) ? null : value;
  }
  return out;
}

export function valueKey(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

/** Values of `column` across a table's rows, as text, for `= any($1)`. */
export function columnValues(
  rows: readonly MirrorRow[],
  column: string
): string[] {
  const values = new Set<string>();
  for (const row of rows) {
    const key = valueKey(row[column]);
    if (key !== null) values.add(key);
  }
  return [...values];
}

export interface ResolveResult {
  readonly tables: Record<string, MirrorTable>;
  /** Parent rows still needed, by table and parent column. */
  readonly wanted: Array<{ table: string; column: string; values: string[] }>;
  readonly cleared: number;
  readonly dropped: number;
}

/**
 * One pass of foreign key resolution. A reference to a row already in the
 * snapshot stays. A reference into PARENT_TABLES (when `fetchable`) is
 * reported as wanted. Anything else is cleared when nullable; a row whose
 * required reference can't be satisfied is dropped. Callers repeat until no
 * parent is wanted and nothing changes.
 */
export function resolveReferences(
  tables: Record<string, MirrorTable>,
  foreignKeys: readonly ForeignKey[],
  options: { fetchable: ReadonlySet<string> }
): ResolveResult {
  const present = new Map<string, Set<string>>();
  const presentFor = (table: string, column: string): Set<string> => {
    const id = `${table}.${column}`;
    let set = present.get(id);
    if (!set) {
      set = new Set(columnValues(tables[table]?.rows ?? [], column));
      present.set(id, set);
    }
    return set;
  };
  const wanted = new Map<
    string,
    { table: string; column: string; values: Set<string> }
  >();
  let cleared = 0;
  let dropped = 0;
  const next: Record<string, MirrorTable> = {};
  for (const [table, data] of Object.entries(tables)) {
    const keys = foreignKeys.filter(fk => fk.table === table);
    const rows: MirrorRow[] = [];
    for (const original of data.rows) {
      let row = original;
      let keep = true;
      for (const fk of keys) {
        const value = valueKey(row[fk.column]);
        if (value === null) continue;
        if (presentFor(fk.parentTable, fk.parentColumn).has(value)) continue;
        if (options.fetchable.has(fk.parentTable)) {
          const id = `${fk.parentTable}.${fk.parentColumn}`;
          const entry = wanted.get(id) ?? {
            table: fk.parentTable,
            column: fk.parentColumn,
            values: new Set<string>(),
          };
          entry.values.add(value);
          wanted.set(id, entry);
          continue;
        }
        if (fk.notNull) {
          keep = false;
          break;
        }
        row = { ...row, [fk.column]: null };
        cleared += 1;
      }
      if (keep) rows.push(row);
      else dropped += 1;
    }
    next[table] = { primaryKey: data.primaryKey, rows };
  }
  return {
    tables: next,
    wanted: [...wanted.values()].map(entry => ({
      table: entry.table,
      column: entry.column,
      values: [...entry.values],
    })),
    cleared,
    dropped,
  };
}

/** Adds rows not yet present (by primary key). Returns how many were new. */
export function mergeRows(
  tables: Record<string, MirrorTable>,
  table: string,
  primaryKey: readonly string[],
  rows: readonly MirrorRow[]
): number {
  const existing = tables[table] ?? { primaryKey, rows: [] };
  const seen = new Set(existing.rows.map(row => rowKey(row, primaryKey)));
  let added = 0;
  for (const row of rows) {
    const key = rowKey(row, primaryKey);
    if (seen.has(key)) continue;
    if (existing.rows.length >= MAX_ROWS_PER_TABLE) {
      throw new Error(
        `Staging profile mirror: ${table} exceeds ${MAX_ROWS_PER_TABLE} rows`
      );
    }
    seen.add(key);
    existing.rows.push(row);
    added += 1;
  }
  tables[table] = existing;
  return added;
}

/**
 * Replaces every reference to a remapped parent row (e.g. a production user
 * whose email already belongs to a different staging user).
 */
export function remapReferences(
  tables: Record<string, MirrorTable>,
  foreignKeys: readonly ForeignKey[],
  parentTable: string,
  parentColumn: string,
  mapping: ReadonlyMap<string, string>
): Record<string, MirrorTable> {
  if (mapping.size === 0) return tables;
  const next: Record<string, MirrorTable> = {};
  for (const [table, data] of Object.entries(tables)) {
    const keys = foreignKeys.filter(
      fk =>
        fk.table === table &&
        fk.parentTable === parentTable &&
        fk.parentColumn === parentColumn
    );
    const ownColumn = table === parentTable ? parentColumn : null;
    next[table] = {
      primaryKey: data.primaryKey,
      rows: data.rows.map(row => {
        let out = row;
        for (const fk of keys) {
          const value = valueKey(out[fk.column]);
          const mapped = value === null ? undefined : mapping.get(value);
          if (mapped !== undefined) out = { ...out, [fk.column]: mapped };
        }
        if (ownColumn) {
          const value = valueKey(out[ownColumn]);
          const mapped = value === null ? undefined : mapping.get(value);
          if (mapped !== undefined) out = { ...out, [ownColumn]: mapped };
        }
        return out;
      }),
    };
  }
  return next;
}

/** Row counts only: receipts go to a public run summary. */
export function snapshotCounts(
  tables: Record<string, MirrorTable>
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(tables)
      .filter(([, data]) => data.rows.length > 0)
      .map(([table, data]) => [table, data.rows.length])
      .sort(([a], [b]) => String(a).localeCompare(String(b)))
  );
}

export function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`Unexpected identifier: ${name}`);
  }
  return `"${name}"`;
}

/** Upsert of rows supplied as one JSON array, columns typed by staging. */
export function buildUpsertSql(
  table: string,
  columns: readonly string[],
  primaryKey: readonly string[]
): string {
  const t = quoteIdent(table);
  const cols = columns.map(quoteIdent).join(', ');
  const updates = columns
    .filter(column => !primaryKey.includes(column))
    .map(column => `${quoteIdent(column)} = excluded.${quoteIdent(column)}`);
  const conflict =
    primaryKey.length === 0
      ? 'on conflict do nothing'
      : updates.length === 0
        ? `on conflict (${primaryKey.map(quoteIdent).join(', ')}) do nothing`
        : `on conflict (${primaryKey.map(quoteIdent).join(', ')}) do update set ${updates.join(', ')}`;
  return `insert into ${t} (${cols}) overriding system value select ${cols} from json_populate_recordset(cast(null as ${t}), cast($1 as json)) ${conflict}`;
}
