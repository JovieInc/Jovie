/**
 * Month-to-date Gateway spend by key against each key's monthly limit in
 * ops/registry/spend.json (JOV-17972). Pure; the read lives in
 * scripts/ai-routing-check.mjs.
 */
import { finding, keyLabel, reportKey, round } from './ai-routing-drift.mjs';

/** Spend share of a monthly key limit that warns; 100% fails. */
export const KEY_LIMIT_WARN_PERCENT = 80;

/** Monthly Gateway key limits: spend.json entries that name their key in gatewayKeyName. */
export function monthlyKeyLimits(spend) {
  return (spend?.providers ?? [])
    .filter(
      entry =>
        typeof entry?.gatewayKeyName === 'string' &&
        entry.cap?.period === 'month' &&
        Number.isFinite(entry.cap?.amountUsd)
    )
    .map(entry => ({
      id: entry.id,
      keyName: entry.gatewayKeyName,
      limitUsd: entry.cap.amountUsd,
    }));
}

/**
 * Month-to-date Gateway spend against each key's monthly limit in
 * ops/registry/spend.json: warn at KEY_LIMIT_WARN_PERCENT, fail at 100%. An
 * unread report or a limited key absent from it is said, never shown as fine.
 */
export function evaluateKeyLimits({ spend, monthRows = [], readError = null }) {
  const findings = [];
  const declared = monthlyKeyLimits(spend);
  if (declared.length === 0) {
    findings.push(
      finding(
        'high',
        'key-limit-undeclared',
        'ops/registry/spend.json',
        'No spend.json entry names a gatewayKeyName with a monthly cap, so no Gateway key limit is checked.'
      )
    );
    return { limits: [], findings };
  }
  if (readError) {
    findings.push(
      finding(
        'high',
        'key-limit-unread',
        'month-to-date-report',
        `Month-to-date Gateway spend could not be read (${readError}); the monthly limits of ${declared.map(l => l.keyName).join(', ')} are unchecked this run, not within limit.`
      )
    );
    return {
      limits: declared.map(l => ({
        ...l,
        spentUsd: null,
        percent: null,
        status: 'unread',
      })),
      findings,
    };
  }
  const spent = {};
  for (const row of monthRows) {
    const key = reportKey(row);
    spent[key] = (spent[key] ?? 0) + (row.total_cost ?? 0);
  }
  const limits = declared.map(limit => {
    if (!(limit.keyName in spent)) {
      findings.push(
        finding(
          'medium',
          'key-limit-missing',
          limit.keyName,
          `${keyLabel(limit.keyName)} has a $${limit.limitUsd} monthly limit in spend.json but no row in this month's Gateway report: unused or renamed. Its spend is unknown, not $0.`,
          { limitUsd: limit.limitUsd }
        )
      );
      return { ...limit, spentUsd: null, percent: null, status: 'missing' };
    }
    const spentUsd = spent[limit.keyName];
    const percent = (spentUsd / limit.limitUsd) * 100;
    const extra = {
      spentUsd: round(spentUsd),
      limitUsd: limit.limitUsd,
      percent: round(percent, 1),
    };
    if (percent >= 100) {
      findings.push(
        finding(
          'high',
          'key-limit-reached',
          limit.keyName,
          `${keyLabel(limit.keyName)} has spent $${extra.spentUsd} this month, ${extra.percent}% of its $${limit.limitUsd} limit. The Gateway refuses its calls until the month resets or the limit is raised.`,
          extra
        )
      );
      return { ...limit, ...extra, status: 'reached' };
    }
    if (percent >= KEY_LIMIT_WARN_PERCENT) {
      findings.push(
        finding(
          'medium',
          'key-limit-near',
          limit.keyName,
          `${keyLabel(limit.keyName)} has spent $${extra.spentUsd} this month, ${extra.percent}% of its $${limit.limitUsd} limit (warns at ${KEY_LIMIT_WARN_PERCENT}%).`,
          extra
        )
      );
      return { ...limit, ...extra, status: 'near' };
    }
    return { ...limit, ...extra, status: 'ok' };
  });
  return { limits, findings };
}
