const REGISTRY_PATH = 'canon/automation-registry.jsonl';

export function livenessFingerprint(id) {
  return `automation-liveness-${String(id)
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()}`;
}

/** One Linear report for every critical red in a run (JOV-18284). */
export const LIVENESS_BATCH_FINGERPRINT = 'automation-liveness-critical-red';

export function isQuotaDeferredRow(row) {
  return row?.status === 'unknown' && row?.reason === 'github-quota-deferred';
}

export function isTransientDeferredRow(row) {
  return row?.status === 'unknown' && row?.reason === 'main-ref-transient';
}

export function livenessDecisions(report, previous = {}) {
  const decisions = [];
  const redRows = [];
  let criticalCount = 0;
  for (const row of report.results) {
    if (!row.critical) continue;
    criticalCount += 1;
    const fingerprint = livenessFingerprint(row.id);
    if (row.status === 'fresh' || row.status === 'deferred') {
      if (row.status === 'fresh' && previous[fingerprint] === 'red')
        decisions.push({ action: 'green', fingerprint, id: row.id });
      continue;
    }
    if (isQuotaDeferredRow(row)) continue;
    if (isTransientDeferredRow(row)) continue;
    redRows.push(row);
  }
  if (redRows.length) {
    const table = redRows
      .map(
        row =>
          `| \`${row.id}\` | ${row.status} | ${row.lastProofAt ?? 'none'} | ${row.budgetMinutes}m | ${row.reason ?? ''} |`
      )
      .join('\n');
    decisions.push({
      action: 'red',
      fingerprint: LIVENESS_BATCH_FINGERPRINT,
      id: 'batch',
      ids: redRows.map(row => row.id),
      detail: [
        `${redRows.length} of ${criticalCount} critical automation(s) are not fresh:`,
        '',
        '| id | status | last heartbeat | budget | reason |',
        '|---|---|---|---|---|',
        table,
        '',
        'Escalation owners and receipts are listed per row in the automation liveness workflow summary.',
        `Registry: ${REGISTRY_PATH}.`,
      ].join('\n'),
    });
  } else if (previous[LIVENESS_BATCH_FINGERPRINT] === 'red') {
    decisions.push({
      action: 'green',
      fingerprint: LIVENESS_BATCH_FINGERPRINT,
      id: 'batch',
    });
  }
  return decisions;
}
