// Recurring queue-ejection signature ledger (TIM-239, RSI shortlist #1 of the
// 2026-12-10 loop inventory: the eject sensor fires daily, the dedup/ratchet
// stage was manual). Main Red Eject already posts structured evidence on every
// ejection and TIM-161's supervisor logs failed merge-group receipts, but
// nothing groups those receipts into recurring failure classes, so the
// 2026-11-19 cancel-cause analysis had to be done by hand.
//
// Dedup key (JOV-6 sign-off 2026-12-10): failing check x workflow x path-class.
// One fingerprint per class; a threshold files exactly one Linear issue per
// recurring class through the repo's existing fingerprint-dedup helper, and
// a recurrence updates that issue instead of refiling.
//
// This module is the pure half; the CLI half (scripts/queue-ejection-ledger.mjs)
// does all GitHub and Linear I/O. Read-only on the queue: no dequeue, enqueue
// or label writes anywhere in this loop.
import { createHash } from 'node:crypto';
import { parseQueueRef } from './merge-queue-cancel-causes.mjs';

export const LEDGER_SCHEMA = 'jovie-queue-ejection-ledger/v1';
export const ISSUE_OWNER_SURFACE = 'DevOps (JOVI-6)';
export const ISSUE_PROGRAM = 'TIM-181';

/** Required merge_group workflows whose terminal failure ejects an entry. */
export const EJECTING_WORKFLOWS = Object.freeze([
  '.github/workflows/ci.yml',
  '.github/workflows/company-guards.yml',
  '.github/workflows/pr-size-guard.yml',
  '.github/workflows/fork-pr-gate.yml',
]);

/** Terminal conclusions that eject a queue entry (a cancel is not a failure). */
export const EJECTING_CONCLUSIONS = Object.freeze(['failure', 'timed_out']);

/** Default recurrence threshold: class must fail this many distinct PRs. */
export const DEFAULT_MIN_PRS = 3;

const DAY_MS = 86_400_000;

/**
 * Failing-check name from a job name: keep the job's lane identity, drop the
 * shard index that rotates between runs (`Unit Tests (3/14)` -> `Unit Tests`,
 * `ci-fast (structural web)` unchanged) so the same check keeps one class.
 */
export function normalizeCheck(jobName) {
  return String(jobName ?? '')
    .trim()
    .replace(/(?:\s*\(\s*\d+\s*\/\s*\d+\s*\))+\s*$/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Normalized failing checks of one merge-group run from its jobs listing.
 * A cancelled job is the group's own cascade, never the ejecting check.
 */
export function failedChecksFromJobs(jobs) {
  const names = new Set();
  for (const job of jobs ?? []) {
    if (!EJECTING_CONCLUSIONS.includes(job?.conclusion)) continue;
    const name = normalizeCheck(job.name);
    if (name) names.add(name);
  }
  return [...names].sort();
}

/**
 * Dominant changed-path class of one source PR (the `path-class` of the dedup
 * key): first path segment, plus the second when the first is a monorepo
 * container. Ties break lexicographically so one diff always maps to one
 * class.
 */
export function pathClassOf(files) {
  const counts = new Map();
  for (const file of files ?? []) {
    const parts = String(file?.filename ?? '').split('/');
    const cls =
      parts[0] === 'apps' || parts[0] === 'packages'
        ? `${parts[0]}/${parts[1] ?? ''}`.replace(/\/$/u, '')
        : parts[0];
    if (!cls) continue;
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  }
  const [dominant] = [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
  );
  return dominant?.[0] ?? null;
}

/** Stable fingerprint of one ledger class: sha256 of the three key parts. */
export function classFingerprint(check, workflow, pathClass) {
  const parts = [check, workflow, pathClass];
  for (const part of parts)
    if (typeof part !== 'string' || !part.trim())
      throw new Error(
        `classFingerprint: empty key part in ${JSON.stringify(parts)}`
      );
  return `queue-eject-${createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 16)}`;
}

/**
 * Group failed-run receipts into ledger classes.
 * @param {Array<{runId: number, runUrl: string, workflow: string, pr: number, sha: string, createdAt: string, checks?: string[]}>} receipts
 * @param {Record<number, string|null>} filesByPr changed-path class per source PR
 */
export function classifyReceipts(receipts, filesByPr = {}) {
  const byFingerprint = new Map();
  const entries = new Set();
  const prs = new Set();
  let unattributed = 0;
  const receiptFingerprints = [];
  for (const receipt of receipts ?? []) {
    const fingerprintsOfReceipt = new Set();
    receiptFingerprints.push(fingerprintsOfReceipt);
    const ref =
      parseQueueRef(`gh-readonly-queue/main/pr-${receipt.pr}-${receipt.sha}`) ??
      null;
    if (ref) entries.add(`${receipt.pr}@${receipt.sha}`);
    prs.add(receipt.pr);
    const pathClass = filesByPr[receipt.pr] ?? null;
    const checks = effectiveChecks(receipt.checks);
    for (const check of checks) {
      if (!pathClass) {
        unattributed += 1;
        continue;
      }
      const fingerprint = classFingerprint(check, receipt.workflow, pathClass);
      fingerprintsOfReceipt.add(fingerprint);
      let row = byFingerprint.get(fingerprint);
      if (!row) {
        row = {
          fingerprint,
          check,
          workflow: receipt.workflow,
          pathClass,
          failedRuns: 0,
          distinctPrs: new Set(),
          firstSeen: receipt.createdAt,
          lastSeen: receipt.createdAt,
          exampleRuns: [],
        };
        byFingerprint.set(fingerprint, row);
      }
      row.failedRuns += 1;
      row.distinctPrs.add(receipt.pr);
      if (receipt.createdAt < row.firstSeen) row.firstSeen = receipt.createdAt;
      if (receipt.createdAt > row.lastSeen) row.lastSeen = receipt.createdAt;
      if (row.exampleRuns.length < 3)
        row.exampleRuns.push({
          runId: receipt.runId,
          url: receipt.runUrl,
          pr: receipt.pr,
        });
    }
  }
  const classes = [...byFingerprint.values()]
    .map(row => ({ ...row, distinctPrs: row.distinctPrs.size }))
    .sort(
      (a, b) =>
        b.failedRuns - a.failedRuns ||
        b.distinctPrs - a.distinctPrs ||
        (a.fingerprint < b.fingerprint ? -1 : 1)
    );
  return {
    classes,
    receiptFingerprints,
    totals: {
      failedReceipts: receipts?.length ?? 0,
      entries: entries.size,
      distinctPrs: prs.size,
      unattributedChecks: unattributed,
    },
  };
}

/**
 * Terminal required contexts of a ci.yml merge-group run: they fail together
 * with whichever lane actually failed, so a run whose only failing checks are
 * these reports its umbrella, never one class per reporting layer.
 */
export const UMBRELLA_REPORT_CHECKS = Object.freeze([
  'PR Ready',
  'Product Lane Receipt',
  'ci-fast',
]);

/**
 * The checks a receipt classifies on: specific failing lanes when any failed,
 * else the umbrella reporting contexts (still real evidence, never dropped).
 */
export function effectiveChecks(checks) {
  const specific = (checks ?? []).filter(
    check => !UMBRELLA_REPORT_CHECKS.includes(check)
  );
  return specific.length ? specific : (checks ?? []);
}

/** Classes at or over the recurrence threshold, highest volume first. */
export function recurringClasses(classes, minPrs = DEFAULT_MIN_PRS) {
  return classes.filter(row => row.distinctPrs >= minPrs);
}

/**
 * The committed snapshot block (`gistSlo.queueEjection`): the metric surface
 * `queue_ejection.recurring_class_count` rides the existing shipping-SLO
 * snapshot, so no new service or pipeline serves it.
 */
export function buildLedgerSnapshot(
  {
    receipts,
    filesByPr,
    now = Date.now(),
    windowDays = 14,
    minPrs = DEFAULT_MIN_PRS,
    ejectedPrsObserved = null,
  },
  classify = classifyReceipts
) {
  const { classes, totals, receiptFingerprints } = classify(
    receipts,
    filesByPr
  );
  const recurring = recurringClasses(classes, minPrs);
  const recurringFingerprints = new Set(recurring.map(row => row.fingerprint));
  // Share of ejected entries (receipts) explained by at least one recurring
  // class; one receipt can classify into several checks, so counting class
  // runs would double-count past 1.
  const explainedReceipts = (receiptFingerprints ?? []).filter(fingerprints =>
    [...fingerprints].some(fp => recurringFingerprints.has(fp))
  ).length;
  return {
    schema: LEDGER_SCHEMA,
    at: new Date(now).toISOString(),
    windowDays,
    threshold: { minPrs },
    totals: { ...totals, ejectedPrsObserved },
    queue_ejection_recurring_class_count: recurring.length,
    recurringClassCount: recurring.length,
    recurringShareOfReceipts:
      totals.failedReceipts > 0
        ? Math.round((explainedReceipts / totals.failedReceipts) * 1000) / 1000
        : null,
    classes: classes.map(row => ({
      fingerprint: row.fingerprint,
      check: row.check,
      workflow: row.workflow,
      pathClass: row.pathClass,
      failedRuns: row.failedRuns,
      distinctPrs: row.distinctPrs,
      firstSeen: row.firstSeen,
      lastSeen: row.lastSeen,
      exampleRuns: row.exampleRuns,
    })),
    recurring: recurring.map(row => row.fingerprint),
  };
}

/**
 * One Linear issue per recurring class, deduped on the class fingerprint
 * through upsertLinearIssueByTitleFingerprint (title carries the fingerprint,
 * so a recurrence updates the same issue instead of refiling).
 */
export function planIssues(snapshot, { repo = 'JovieInc/Jovie' } = {}) {
  const byFingerprint = new Map(
    snapshot.classes.map(row => [row.fingerprint, row])
  );
  return (snapshot.recurring ?? []).map(fingerprint => {
    const row = byFingerprint.get(fingerprint);
    const runLines = row.exampleRuns
      .map(run => `- ${run.url} (PR #${run.pr})`)
      .join('\n');
    return {
      fingerprint,
      title: `[${row.fingerprint}] Recurring queue ejection: ${row.check} x ${row.workflow} x ${row.pathClass}`,
      description: [
        `Automated queue-ejection ledger (TIM-239, dedup key failing check x workflow x path-class). This class failed ${row.failedRuns} merge-group run(s) across ${row.distinctPrs} distinct PRs in the last ${snapshot.windowDays} days, first seen ${row.firstSeen}, last seen ${row.lastSeen}.`,
        '',
        '## Source',
        `- Repository: ${repo}`,
        `- Ledger: docs/metrics/queue-ejection-latest.json (shipping-SLO snapshot block queueEjection)`,
        '',
        '## Evidence',
        runLines || '- (run URLs trimmed from snapshot)',
        '',
        '## Why it matters',
        `Every merge-group ejection stalls the queue head and every crew's PRs behind it (snapshot ejection rate vs 10% target). Recurring classes are the compounding part: the same check keeps ejecting new entries until the class itself is fixed.`,
        '',
        '## Done when',
        `- The class drops below the recurrence threshold (fewer than ${snapshot.threshold.minPrs} distinct PRs per ${snapshot.windowDays}-day window) in the next scheduled ledger run.`,
        `- The failing check is green on a representative re-run of one of the example merge-group runs above.`,
        '',
        `Owning surface: ${ISSUE_OWNER_SURFACE} (merge-queue program ${ISSUE_PROGRAM}).`,
      ].join('\n'),
    };
  });
}

/** Daily ledger rows: one per class per date, idempotent for the same date. */
export function ledgerRowsForDate(snapshot, dateIso) {
  const date = String(dateIso).slice(0, 10);
  return snapshot.classes.map(row => ({
    schema: LEDGER_SCHEMA,
    date,
    fingerprint: row.fingerprint,
    check: row.check,
    workflow: row.workflow,
    pathClass: row.pathClass,
    failedRuns: row.failedRuns,
    distinctPrs: row.distinctPrs,
    recurring: (snapshot.recurring ?? []).includes(row.fingerprint),
  }));
}

/**
 * Merge new rows into an existing NDJSON ledger: same date+class replaces.
 * Accepts the existing ledger as NDJSON lines or as parsed row objects.
 */
export const LEDGER_RETENTION_DAYS = 90;

export function mergeLedgerRows(existingRows, newRows) {
  const asRow = entry => {
    if (typeof entry === 'string') {
      try {
        return JSON.parse(entry);
      } catch {
        return null;
      }
    }
    return entry && typeof entry === 'object' ? entry : null;
  };
  const kept = [];
  const newDates = new Set(newRows.map(row => row.date));
  for (const entry of existingRows ?? []) {
    const row = asRow(entry);
    if (!row) continue;
    if (!newDates.has(row.date) || row.schema !== LEDGER_SCHEMA) kept.push(row);
  }
  const keyed = new Map(
    kept.map(row => [`${row.date}|${row.fingerprint}`, row])
  );
  for (const row of newRows) keyed.set(`${row.date}|${row.fingerprint}`, row);
  const newest = newRows.reduce(
    (max, row) => (row.date > max ? row.date : max),
    ''
  );
  const cutoff = newest
    ? new Date(Date.parse(newest) - LEDGER_RETENTION_DAYS * DAY_MS)
        .toISOString()
        .slice(0, 10)
    : '';
  return [...keyed.values()]
    .filter(row => !cutoff || row.date >= cutoff)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(row => JSON.stringify(row));
}

/** Trimmed block for the shipping-SLO gist; full classes stay in the ledger file. */
export function snapshotSummary(snapshot) {
  const out = {
    schema: snapshot?.schema ?? LEDGER_SCHEMA,
    at: snapshot?.at ?? null,
    windowDays: snapshot?.windowDays ?? null,
    threshold: snapshot?.threshold ?? null,
    totals: snapshot?.totals ?? null,
    queue_ejection_recurring_class_count:
      snapshot?.queue_ejection_recurring_class_count ?? null,
    recurringClassCount: snapshot?.recurringClassCount ?? null,
    recurringShareOfReceipts: snapshot?.recurringShareOfReceipts ?? null,
    recurring: snapshot?.recurring ?? [],
    topClasses: (snapshot?.classes ?? [])
      .slice(0, 5)
      .map(
        ({
          check,
          workflow,
          pathClass,
          failedRuns,
          distinctPrs,
          firstSeen,
          lastSeen,
        }) => ({
          check,
          workflow,
          pathClass,
          failedRuns,
          distinctPrs,
          firstSeen,
          lastSeen,
        })
      ),
  };
  if (snapshot?.deferred) out.deferred = snapshot.deferred;
  return out;
}

/**
 * Stage-event contract rows for one collector run
 * (entity `queue-ejection` in docs/metrics/stage-manifest.json).
 */
export function stageEventsForRun({
  runId,
  attempt = 1,
  runUrl = null,
  actor = 'queue-ejection-ledger',
  collectStart = null,
  collectEnd = null,
  classifyStart = null,
  classifyEnd = null,
  fileStart = null,
  fileEnd = null,
  filed = null,
  deferred = false,
}) {
  const iso = value => (value == null ? null : new Date(value).toISOString());
  const entityId = `${runId}/${attempt}`;
  const row = (stage, enteredAt, exitedAt, outcome) => ({
    schema: 'jovie-stage-event/v1',
    entityType: 'queue-ejection',
    entityId,
    stage,
    enteredAt: iso(enteredAt),
    exitedAt: iso(exitedAt),
    actor,
    outcome,
    sourceReceipt: runUrl,
  });
  const rows = [];
  if (collectStart)
    rows.push(
      row(
        'collect',
        collectStart,
        collectEnd,
        deferred ? 'failed' : collectEnd ? 'completed' : 'open'
      )
    );
  if (!deferred && classifyStart)
    rows.push(
      row(
        'classify',
        classifyStart,
        classifyEnd,
        classifyEnd ? 'completed' : 'open'
      )
    );
  if (fileStart)
    rows.push(
      row(
        'file',
        fileStart,
        fileEnd,
        filed === null ? 'open' : filed ? 'completed' : 'failed'
      )
    );
  return rows;
}

/** Human summary for the workflow step and the backfill report. */
export function markdownSummary(snapshot) {
  const t = snapshot.totals ?? {};
  const lines = [
    '## Queue ejection signature ledger',
    '',
    `- Window: ${snapshot.windowDays}d (threshold ${snapshot.threshold.minPrs} distinct PRs)`,
    `- Failed merge-group receipts: ${t.failedReceipts ?? 0} across ${t.entries ?? 0} ejected entries / ${t.distinctPrs ?? 0} PRs`,
    `- Ejector incidents observed: ${t.ejectedPrsObserved ?? 'unknown'}`,
    `- Recurring classes: ${snapshot.recurringClassCount} (${snapshot.recurringShareOfReceipts ?? 'unknown'} of receipts explained)`,
    '',
    '| Failed runs | Distinct PRs | Check | Workflow | Path class |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of snapshot.classes.slice(0, 10))
    lines.push(
      `| ${row.failedRuns} | ${row.distinctPrs} | \`${row.check}\` | \`${row.workflow}\` | \`${row.pathClass}\` |`
    );
  if (!snapshot.classes.length) lines.push('| 0 | 0 | none | none | none |');
  return lines.join('\n');
}

/** Ledger classes a budget guard defers to nothing: unknown, never zero. */
export function deferredSnapshot({
  now = Date.now(),
  windowDays = 14,
  reason,
} = {}) {
  return {
    schema: LEDGER_SCHEMA,
    at: new Date(now).toISOString(),
    windowDays,
    threshold: { minPrs: DEFAULT_MIN_PRS },
    totals: {
      failedReceipts: null,
      entries: null,
      distinctPrs: null,
      unattributedChecks: null,
      ejectedPrsObserved: null,
    },
    queue_ejection_recurring_class_count: null,
    recurringClassCount: null,
    recurringShareOfReceipts: null,
    classes: [],
    recurring: [],
    deferred: reason ?? 'budget-deferred',
  };
}

export const WINDOW_DAYS_DEFAULT = 14;
export const DAY_MS_ = DAY_MS;
