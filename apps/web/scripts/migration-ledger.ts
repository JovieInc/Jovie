/**
 * Ledger-verified Drizzle migrations.
 *
 * Drizzle picks work by one rule: apply every journal entry whose `when` is
 * newer than the ledger row with the latest `created_at`. It never compares
 * hashes, and it returns normally when it applied nothing. This module plans
 * with that same rule, compares ledger identity (hash and timestamp) for
 * everything else, and proves the result by reading the ledger before and
 * after under the migration lock.
 *
 * It only reads the ledger. Gaps are reported, never backfilled.
 */

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import type { MissingMigration as HashedMigration } from './verify-db-migrations';

export type { HashedMigration };

export interface LedgerRow {
  id: number;
  hash: string;
  createdAt: number | null;
}

export interface LedgerClient {
  query(text: string): Promise<{ rows: unknown[] }>;
}

export interface HistoricalGap {
  tag: string;
  when: number;
  /** A row holds this timestamp under another hash, so the file was rewritten. */
  reason: 'no-row' | 'different-hash';
}

export interface MigrationPlan {
  /** Exactly what Drizzle will apply. */
  pending: HashedMigration[];
  /** Pending entries whose SQL the ledger already records under another timestamp. */
  replays: string[];
  /** Unrecorded entries Drizzle will not apply, older than recorded ones. */
  historicalGaps: HistoricalGap[];
  /** Unrecorded entries newer than every recorded one that Drizzle will still skip. */
  skippedNewest: string[];
  /** Recorded SQL whose ledger timestamp differs from the journal. */
  retimed: string[];
  /** Ledger rows whose hash matches no journal file. */
  unknownRows: LedgerRow[];
  duplicateRows: number;
}

/**
 * - applied: the ledger gained exactly the pending migrations.
 * - no-op: nothing was pending and the ledger did not change.
 * - failed: the migrator threw and the ledger is proven unchanged.
 * - uncertain: the ledger could not be read, or it changed in an unplanned way.
 */
export type MigrationOutcome = 'applied' | 'no-op' | 'failed' | 'uncertain';

export interface LockedSession {
  client: LedgerClient;
  /** `discard` drops the connection without unlocking it first. */
  close(options?: { discard?: boolean }): Promise<void>;
}

export interface VerifiedMigration {
  outcome: MigrationOutcome;
  plan: MigrationPlan;
  before: LedgerRow[];
  after: LedgerRow[] | null;
  /** The result was read on a new connection after the first one failed. */
  reconciled: boolean;
  error: unknown;
}

const identity = (hash: string, createdAt: number | null) =>
  `${createdAt}:${hash}`;

export async function readLedger(client: LedgerClient): Promise<LedgerRow[]> {
  const [table] = (
    await client.query(
      "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present"
    )
  ).rows as { present: boolean }[];
  if (!table?.present) return [];

  const { rows } = await client.query(
    'SELECT id, hash, created_at::text AS created_at FROM drizzle.__drizzle_migrations ORDER BY created_at, id'
  );
  return (
    rows as { id: number; hash: string; created_at: string | null }[]
  ).map(row => ({
    id: row.id,
    hash: row.hash,
    createdAt: row.created_at === null ? null : Number(row.created_at),
  }));
}

/**
 * Drizzle reads `ORDER BY created_at DESC LIMIT 1`. Postgres sorts NULL first
 * there, and Drizzle turns it into 0, which replays the whole journal.
 */
function drizzleWatermark(ledger: LedgerRow[]): number {
  if (ledger.some(row => row.createdAt === null)) return 0;
  return Math.max(
    ...ledger.map(row => Number(row.createdAt)),
    Number.NEGATIVE_INFINITY
  );
}

export function planMigrations(
  journal: HashedMigration[],
  ledger: LedgerRow[]
): MigrationPlan {
  const watermark = drizzleWatermark(ledger);
  const identities = new Set(
    ledger.map(row => identity(row.hash, row.createdAt))
  );
  const hashes = new Set(ledger.map(row => row.hash));
  const timestamps = new Set(ledger.map(row => row.createdAt));
  const journalHashes = new Set(journal.map(entry => entry.hash));

  const pending = journal.filter(entry => entry.when > watermark);
  const settled = journal.filter(entry => entry.when <= watermark);
  const unrecorded = settled.filter(entry => !hashes.has(entry.hash));
  const newestRecorded = Math.max(
    ...settled.filter(entry => hashes.has(entry.hash)).map(entry => entry.when),
    Number.NEGATIVE_INFINITY
  );

  return {
    pending,
    replays: pending
      .filter(entry => hashes.has(entry.hash))
      .map(entry => entry.tag),
    historicalGaps: unrecorded
      .filter(entry => entry.when < newestRecorded)
      .map(entry => ({
        tag: entry.tag,
        when: entry.when,
        reason: timestamps.has(entry.when) ? 'different-hash' : 'no-row',
      })),
    skippedNewest: unrecorded
      .filter(entry => entry.when >= newestRecorded)
      .map(entry => entry.tag),
    retimed: settled
      .filter(
        entry =>
          hashes.has(entry.hash) &&
          !identities.has(identity(entry.hash, entry.when))
      )
      .map(entry => entry.tag),
    unknownRows: ledger.filter(row => !journalHashes.has(row.hash)),
    duplicateRows: ledger.length - identities.size,
  };
}

function rowKeys(ledger: LedgerRow[]) {
  return new Map(
    ledger.map(row => [`${row.id}:${identity(row.hash, row.createdAt)}`, row])
  );
}

export function diffLedger(before: LedgerRow[], after: LedgerRow[]) {
  const old = rowKeys(before);
  const current = rowKeys(after);
  return {
    added: [...current].filter(([key]) => !old.has(key)).map(([, row]) => row),
    removed: [...old]
      .filter(([key]) => !current.has(key))
      .map(([, row]) => row),
  };
}

function decideOutcome(
  plan: MigrationPlan,
  before: LedgerRow[],
  after: LedgerRow[] | null,
  failed: boolean
): MigrationOutcome {
  if (!after) return 'uncertain';
  const { added, removed } = diffLedger(before, after);
  if (removed.length > 0) return 'uncertain';

  if (added.length === 0) {
    if (failed) return 'failed';
    return plan.pending.length === 0 ? 'no-op' : 'uncertain';
  }

  const expected = plan.pending.map(entry => identity(entry.hash, entry.when));
  const actual = added.map(row => identity(row.hash, row.createdAt));
  return expected.sort().join() === actual.sort().join()
    ? 'applied'
    : 'uncertain';
}

/**
 * Run the migrator between two ledger reads under one lock.
 *
 * Drizzle commits the SQL and its ledger rows in one transaction, so the rows
 * prove the commit. After an error the first connection is dropped and the
 * ledger is read on a new one. That connection must win the same session lock,
 * which Postgres frees only once the old session, and its transaction, ended.
 */
export async function runVerifiedMigration<
  Session extends LockedSession,
>(options: {
  journal: HashedMigration[];
  openSession: () => Promise<Session>;
  applyMigrations: (session: Session) => Promise<void>;
  onPlan?: (plan: MigrationPlan, before: LedgerRow[]) => void;
}): Promise<VerifiedMigration> {
  let session: Session | null = await options.openSession();
  let after: LedgerRow[] | null = null;
  let reconciled = false;
  let error: unknown = null;
  try {
    const before = await readLedger(session.client);
    const plan = planMigrations(options.journal, before);
    options.onPlan?.(plan, before);

    try {
      await options.applyMigrations(session);
      after = await readLedger(session.client);
    } catch (cause) {
      error = cause;
      const broken = session;
      session = null;
      await broken.close({ discard: true });
      try {
        session = await options.openSession();
        after = await readLedger(session.client);
        reconciled = true;
      } catch {
        after = null;
      }
    }

    return {
      outcome: decideOutcome(plan, before, after, error !== null),
      plan,
      before,
      after,
      reconciled,
      error,
    };
  } finally {
    await session?.close();
  }
}

function summarizeLedger(journal: HashedMigration[], ledger: LedgerRow[]) {
  const latest = ledger.at(-1);
  return {
    rows: ledger.length,
    sha256: createHash('sha256')
      .update(ledger.map(row => identity(row.hash, row.createdAt)).join('\n'))
      .digest('hex'),
    latest: latest
      ? {
          tag: journal.find(entry => entry.hash === latest.hash)?.tag ?? null,
          hash: latest.hash,
          createdAt: latest.createdAt,
        }
      : null,
  };
}

function getCurrentRevision(): string {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** Holds hashes, tags and counts only: no URL, host, credential or error text. */
export function buildReceipt(input: {
  phase: 'preflight' | 'migrate';
  journal: HashedMigration[];
  before: LedgerRow[];
  plan: MigrationPlan;
  result?: VerifiedMigration;
}) {
  const { journal, before, plan, result } = input;
  const diff = result?.after ? diffLedger(before, result.after) : null;
  const tagOf = (row: LedgerRow) =>
    journal.find(entry => entry.hash === row.hash)?.tag ?? row.hash;
  return {
    schema: 'jovie.migration-ledger/v1',
    phase: input.phase,
    revision: getCurrentRevision(),
    run: process.env.GITHUB_RUN_ID ?? null,
    attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    outcome: result?.outcome ?? null,
    reconciled: result?.reconciled ?? false,
    journalEntries: journal.length,
    before: summarizeLedger(journal, before),
    after: result?.after ? summarizeLedger(journal, result.after) : null,
    added: diff?.added.map(tagOf) ?? null,
    removed: diff?.removed.map(tagOf) ?? null,
    pending: plan.pending.map(entry => entry.tag),
    replays: plan.replays,
    skippedNewest: plan.skippedNewest,
    historicalGaps: plan.historicalGaps,
    retimed: plan.retimed,
    unknownRows: plan.unknownRows.map(({ hash, createdAt }) => ({
      hash,
      createdAt,
    })),
    duplicateRows: plan.duplicateRows,
  };
}

export type MigrationReceipt = ReturnType<typeof buildReceipt>;

const list = (tags: string[]) =>
  tags.length > 12
    ? `${tags.length} (${tags.slice(0, 12).join(', ')}, …)`
    : `${tags.length}${tags.length > 0 ? ` (${tags.join(', ')})` : ''}`;

export function describeReceipt(receipt: MigrationReceipt): string[] {
  const { before, after } = receipt;
  const lines = [
    `Pending migrations: ${list(receipt.pending)}`,
    `Ledger before: ${before.rows} rows, sha256 ${before.sha256}`,
  ];
  if (receipt.phase === 'migrate') {
    lines.push(
      after
        ? `Ledger after: ${after.rows} rows, sha256 ${after.sha256}`
        : 'Ledger after: could not be read',
      `Outcome: ${receipt.outcome}${receipt.reconciled ? ' (read on a new connection after an error)' : ''}`
    );
    if (receipt.added) lines.push(`Rows added: ${list(receipt.added)}`);
  }
  if (receipt.skippedNewest.length > 0) {
    lines.push(
      `Newest migrations missing from the ledger that Drizzle will skip: ${list(receipt.skippedNewest)}`
    );
  }
  if (receipt.replays.length > 0) {
    lines.push(
      `Pending migrations already recorded at another time: ${list(receipt.replays)}`
    );
  }
  if (receipt.historicalGaps.length > 0) {
    lines.push(
      `Historical gaps, not pending: ${list(receipt.historicalGaps.map(gap => `${gap.tag} [${gap.reason}]`))}`
    );
  }
  if (receipt.retimed.length > 0) {
    lines.push(`Recorded at another time: ${list(receipt.retimed)}`);
  }
  if (receipt.unknownRows.length > 0) {
    lines.push(
      `Ledger rows matching no migration file: ${list(receipt.unknownRows.map(row => `${row.hash.slice(0, 12)} at ${row.createdAt}`))}`
    );
  }
  if (receipt.duplicateRows > 0) {
    lines.push(`Duplicate ledger rows: ${receipt.duplicateRows}`);
  }
  return lines;
}

/** Write the receipt to the job log and, in Actions, to the step summary. */
export function publishReceipt(receipt: MigrationReceipt): void {
  console.log(`MIGRATION_LEDGER_RECEIPT ${JSON.stringify(receipt)}`);
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  appendFileSync(
    summaryPath,
    [
      `### Migration ledger: ${receipt.outcome ?? 'preflight'}`,
      '',
      ...describeReceipt(receipt).map(line => `- ${line}`),
      '',
      '',
    ].join('\n')
  );
}
