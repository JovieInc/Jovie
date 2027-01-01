/**
 * Repair-audit and per-merge counts from jovie-clean-merges/v1.
 * These are not the clean rate.
 */

import {
  countText,
  field,
  finite,
  record,
  type ShippingField,
  text,
} from './fields';

export const CLEAN_MERGES_REPORT_URL =
  'https://raw.githubusercontent.com/JovieInc/Jovie/main/docs/metrics/clean-merges-latest.json';

const REPAIR_COUNTS = [
  'repairCandidateFixPrs',
  'bodiesReadOnCandidates',
  'bodiesUnreadOnCandidates',
  'fixForwardEvidenceUnavailableOrigins',
] as const;

const REPAIR_MARKED = [
  'knownRepairConfirmedOrigins',
  'knownRepairPossibleOrigins',
] as const;

export function unknownCleanField(
  id: string,
  label: string,
  reason: string,
  sourceAt: string | null,
  window: string,
  nowMs: number
): ShippingField {
  return field(
    {
      id,
      label,
      value: null,
      source: CLEAN_MERGES_REPORT_URL,
      sourceAt,
      window,
      reason,
      staleAfterMs: 30 * 60 * 60_000,
    },
    nowMs
  );
}

export function coverageText(value: unknown): string | null {
  const n = finite(value);
  return n === null ? null : String(n);
}

/** Marked repair counts. atLeast is shown as "at least N". */
export function markedCountText(value: unknown): string | null {
  const bare = finite(value);
  if (bare !== null) return String(bare);
  const body = record(value);
  if (!body) return null;
  const atLeast = finite(body.atLeast);
  if (atLeast !== null) return `at least ${atLeast}`;
  const exact = finite(body.exact);
  if (exact !== null) return String(exact);
  const count = finite(body.count) ?? finite(body.value);
  const mark = text(body.precision) ?? text(body.mark);
  if (count === null || !mark) return null;
  if (mark === 'atLeast') return `at least ${count}`;
  if (mark === 'exact') return String(count);
  return null;
}

export function measuredCleanCount(
  id: string,
  label: string,
  value: string | null,
  source: string,
  sourceAt: string | null,
  window: string,
  missing: string,
  nowMs: number
): ShippingField {
  return field(
    {
      id,
      label,
      value,
      source,
      sourceAt,
      window,
      reason: value === null ? missing : null,
      staleAfterMs: 30 * 60 * 60_000,
    },
    nowMs
  );
}

export function repairFields(
  report: Record<string, unknown>,
  sourceAt: string | null,
  nowMs: number
): ShippingField[] {
  const audit = record(report.repairAudit) ?? report;
  const counts = REPAIR_COUNTS.map(name =>
    measuredCleanCount(
      `clean-repair-${name}`,
      name,
      countText(audit[name]),
      `${CLEAN_MERGES_REPORT_URL}#${name}`,
      sourceAt,
      'repair audit, not the clean rate',
      `${name} was not published`,
      nowMs
    )
  );
  const marked = REPAIR_MARKED.map(name =>
    measuredCleanCount(
      `clean-repair-${name}`,
      name,
      markedCountText(audit[name]),
      `${CLEAN_MERGES_REPORT_URL}#${name}`,
      sourceAt,
      'repair audit, not the clean rate',
      `${name} was not published`,
      nowMs
    )
  );
  const complete = audit.coverageComplete;
  const completeText =
    complete === true ? 'true' : complete === false ? 'false' : null;
  return [
    ...counts,
    ...marked,
    measuredCleanCount(
      'clean-repair-coverageComplete',
      'coverageComplete',
      completeText,
      `${CLEAN_MERGES_REPORT_URL}#coverageComplete`,
      sourceAt,
      'repair audit, not the clean rate',
      'coverageComplete was not published',
      nowMs
    ),
  ];
}

export function verdictFields(
  verdicts: unknown,
  sourceAt: string | null,
  nowMs: number
): ShippingField[] {
  if (!Array.isArray(verdicts)) {
    return [
      unknownCleanField(
        'clean-verdicts',
        'Per-merge verdicts',
        'verdicts were not published',
        sourceAt,
        'trailing 7 days',
        nowMs
      ),
    ];
  }
  const rows = verdicts.map(item => record(item)).filter(item => item !== null);
  const count = (pred: (row: Record<string, unknown>) => boolean) =>
    String(rows.filter(pred).length);
  const row = (
    id: string,
    label: string,
    value: string,
    hash: string
  ): ShippingField =>
    measuredCleanCount(
      id,
      label,
      value,
      `${CLEAN_MERGES_REPORT_URL}#${hash}`,
      sourceAt,
      'trailing 7 days',
      'verdicts were not published',
      nowMs
    );
  return [
    row(
      'clean-verdicts',
      'Per-merge verdicts',
      String(rows.length),
      'verdicts'
    ),
    row(
      'clean-verdict-fix-forward',
      'verdict reason fix-forward',
      count(item => item.reason === 'fix-forward'),
      'verdicts.reason'
    ),
    row(
      'clean-verdict-evidence-unavailable',
      'verdict reason fix-forward-evidence-unavailable',
      count(item => item.reason === 'fix-forward-evidence-unavailable'),
      'verdicts.reason'
    ),
    row(
      'clean-verdict-possible-fix-forward',
      'possibleFixForward',
      count(item => item.possibleFixForward === true),
      'verdicts.possibleFixForward'
    ),
    row(
      'clean-verdict-qualifying-review',
      'hasQualifyingReview',
      count(item => item.hasQualifyingReview === true),
      'verdicts.hasQualifyingReview'
    ),
    row(
      'clean-verdict-mature',
      'mature',
      count(item => item.mature === true),
      'verdicts.mature'
    ),
    measuredCleanCount(
      'clean-verdict-matures-at',
      'maturesAt',
      latestMaturesAt(rows),
      `${CLEAN_MERGES_REPORT_URL}#verdicts.maturesAt`,
      sourceAt,
      'trailing 7 days',
      'maturesAt was not published',
      nowMs
    ),
  ];
}

function latestMaturesAt(
  rows: readonly Record<string, unknown>[]
): string | null {
  let latest: string | null = null;
  for (const item of rows) {
    const at = text(item.maturesAt);
    if (!at || Number.isNaN(Date.parse(at))) continue;
    if (latest === null || Date.parse(at) > Date.parse(latest)) latest = at;
  }
  return latest;
}
