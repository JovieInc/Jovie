import { writeServerLog } from '@/lib/utils/server-log';
import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { runLegacyDbTransaction } from '@/lib/db/legacy-transaction';

/**
 * Production CRM baseline (JOV-17531): one aggregate SELECT over `contacts`,
 * run inside a READ ONLY transaction, published as a single stderr line of
 * totals. It never returns rows or personal fields. Tag columns are read
 * through to_jsonb so the query runs before and after the tag migration.
 */
export const CRM_NETWORK_METRIC_SCHEMA = 'jovie.crm-network-metric/v1' as const;

export const CRM_NETWORK_METRIC_FIELDS = [
  'total_contacts',
  'distinct_people',
  'key_drift_count',
  'fundraising_people',
  'launch_people',
  'hiring_people',
  'customer_people',
  'purpose_and_source_tagged',
  'network_segment',
] as const;

export type CrmNetworkMetricField = (typeof CRM_NETWORK_METRIC_FIELDS)[number];
export type CrmNetworkMetricCounts = Record<CrmNetworkMetricField, number>;

const DEDUPE_KEY = `CASE WHEN position('@' IN lower(btrim(email_normalized))) > 0 THEN 'email:' || lower(btrim(email_normalized)) WHEN nullif(regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', ''), '') IS NOT NULL THEN 'handle:' || regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', '') ELSE dedupe_key END`;

const tagged = (column: string, tag: string) =>
  `count(DISTINCT dedupe_key) FILTER (WHERE coalesce(to_jsonb(contacts) -> '${column}', CAST('[]' AS jsonb)) ? '${tag}')`;

export const CRM_NETWORK_METRIC_SQL = [
  'SELECT',
  [
    'count(*) AS total_contacts',
    `count(DISTINCT ${DEDUPE_KEY}) AS distinct_people`,
    `count(*) FILTER (WHERE dedupe_key <> ${DEDUPE_KEY}) AS key_drift_count`,
    `${tagged('purpose_tags', 'fundraising')} AS fundraising_people`,
    `${tagged('purpose_tags', 'launch')} AS launch_people`,
    `${tagged('purpose_tags', 'hiring')} AS hiring_people`,
    `${tagged('purpose_tags', 'customer')} AS customer_people`,
    "count(*) FILTER (WHERE jsonb_array_length(coalesce(to_jsonb(contacts) -> 'purpose_tags', CAST('[]' AS jsonb))) > 0 AND jsonb_array_length(coalesce(to_jsonb(contacts) -> 'source_tags', CAST('[]' AS jsonb))) > 0) AS purpose_and_source_tagged",
    "count(*) FILTER (WHERE to_jsonb(contacts) ->> 'segment' = 'network') AS network_segment",
  ].join(',\n  '),
  'FROM contacts',
].join('\n');

const WRITE_OR_SESSION_WORD =
  /\b(insert|update|delete|merge|upsert|alter|drop|create|truncate|grant|revoke|copy|call|do|set|reset|vacuum|lock|listen|notify|prepare|execute|returning|into|set_config|nextval|setval|pg_[a-z_]+)\b/iu;

/** Refuses anything other than one aggregate SELECT statement. */
export function assertCountOnlyQuery(query: string): void {
  const text = query.trim();
  if (!/^select\b/iu.test(text)) {
    throw new Error('crm metric guard: query must be a single SELECT');
  }
  if (text.includes(';')) {
    throw new Error('crm metric guard: query must be one statement');
  }
  if (WRITE_OR_SESSION_WORD.test(text.replace(/'[^']*'/gu, "''"))) {
    throw new Error('crm metric guard: query must not write or change state');
  }
}

/** Accepts exactly one row of the known non-negative integer totals. */
export function parseCountOnlyResult(
  rows: readonly unknown[]
): CrmNetworkMetricCounts {
  if (rows.length !== 1) {
    throw new Error('crm metric guard: expected exactly one aggregate row');
  }
  const row = rows[0];
  if (!row || typeof row !== 'object') {
    throw new Error('crm metric guard: aggregate row must be an object');
  }
  const keys = Object.keys(row).sort();
  const expected = [...CRM_NETWORK_METRIC_FIELDS].sort();
  if (
    keys.length !== expected.length ||
    keys.some((k, i) => k !== expected[i])
  ) {
    throw new Error('crm metric guard: aggregate row has unexpected columns');
  }
  const counts = {} as CrmNetworkMetricCounts;
  for (const field of CRM_NETWORK_METRIC_FIELDS) {
    const raw = (row as Record<string, unknown>)[field];
    const value =
      typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/u.test(raw))
        ? Number(raw)
        : Number.NaN;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`crm metric guard: ${field} is not a count`);
    }
    counts[field] = value;
  }
  return counts;
}

export type ReadAggregateRows = (query: string) => Promise<readonly unknown[]>;

const readInReadOnlyTransaction: ReadAggregateRows = query =>
  runLegacyDbTransaction(
    async tx => {
      await tx.execute(
        drizzleSql`SELECT set_config('statement_timeout', '10000', true)`
      );
      const result = await tx.execute(drizzleSql.raw(query));
      return result.rows;
    },
    { accessMode: 'read only' }
  );

export interface CrmNetworkMetricOptions {
  readonly vercelEnv?: string;
  readonly now?: Date;
  readonly read?: ReadAggregateRows;
  readonly write?: (line: string) => void;
}

export type CrmNetworkMetricResult =
  | { readonly skipped: true; readonly reason: 'not_production' }
  | {
      readonly schema: typeof CRM_NETWORK_METRIC_SCHEMA;
      readonly measuredAt: string;
      readonly counts: CrmNetworkMetricCounts;
    };

/**
 * Measures the CRM baseline on production deployments only (preview and local
 * share a non-production database) and writes one JSON line to stderr, which
 * production builds keep while they strip console calls.
 */
export async function emitCrmNetworkMetric(
  options: CrmNetworkMetricOptions = {}
): Promise<CrmNetworkMetricResult> {
  const vercelEnv = options.vercelEnv ?? process.env.VERCEL_ENV;
  if (vercelEnv !== 'production') {
    return { skipped: true, reason: 'not_production' };
  }
  assertCountOnlyQuery(CRM_NETWORK_METRIC_SQL);
  const read = options.read ?? readInReadOnlyTransaction;
  const counts = parseCountOnlyResult(await read(CRM_NETWORK_METRIC_SQL));
  const result = {
    schema: CRM_NETWORK_METRIC_SCHEMA,
    measuredAt: (options.now ?? new Date()).toISOString(),
    counts,
  };
  writeServerLog(
    'info',
    'crm_network_metric',
    counts,
    'metrics',
    options.write
  );
  return result;
}
