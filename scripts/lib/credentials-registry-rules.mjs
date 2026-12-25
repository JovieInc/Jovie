/**
 * Spend-expiry status rules and third-party grant last-used parsing.
 *
 * These lived in credentials-registry.mjs. They moved here so that module
 * stays within its company-guards size ceiling
 * (scripts/company-guards/size-baseline.json) while the checker still owns
 * the behavior: a resolved expiry stops alerting, and an unknown status
 * fails validation closed instead of muting a live deadline.
 */

/** Statuses that no longer alert. Lapsed, redeemed, and superseded are history. */
const RESOLVED_EXPIRY_STATUSES = new Set(['lapsed', 'redeemed', 'superseded']);
const VALID_EXPIRY_STATUSES = new Set(['active', ...RESOLVED_EXPIRY_STATUSES]);

/** @param {{ status?: string }} dated */
export function isResolvedSpendExpiry(dated) {
  return RESOLVED_EXPIRY_STATUSES.has(dated.status);
}

/**
 * @param {{ id?: string, expiries?: Array<{ id?: string, status?: string }> }} entry
 * @returns {string[]}
 */
export function spendExpiryStatusErrors(entry) {
  const errors = [];
  for (const dated of entry.expiries ?? []) {
    if (dated.status !== undefined && !VALID_EXPIRY_STATUSES.has(dated.status))
      errors.push(
        `${entry.id}: ${dated.id}: unknown expiry status ${dated.status}`
      );
  }
  return errors;
}

/** Months implied by GitHub's "Last used within the last N <unit>" text. */
export function lastUsedMonths(text) {
  if (!text) return null;
  if (/never/i.test(text)) return Infinity;
  const match = /(\d+)\s*(week|month|year)/i.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  return unit === 'week' ? n / 4.35 : unit === 'year' ? n * 12 : n;
}

export const GATEWAY_SPEND_ID = 'vercel-ai-gateway-credits';

export function staleGatewayBalance(entry, observed, nowMs) {
  if (entry.id !== GATEWAY_SPEND_ID) return false;
  const age = nowMs - Date.parse(observed?.observedAt);
  return (
    !Number.isFinite(observed?.balanceUsd) ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 72 * 60 * 60 * 1000
  );
}

export function runwayFindings({
  entry,
  runwayDays,
  balance,
  burn,
  t,
  unknown,
  readStatus,
  round,
}) {
  if (unknown) {
    const reason =
      /^(no-gateway-token|gateway-credits-(unparsed|http-\d{3}))$/.test(
        readStatus
      )
        ? readStatus
        : 'no fresh reading';
    return ['runway', 'runway-page'].map(type => ({
      fingerprint: `spend-${type}:${entry.id}`,
      type,
      severity: 'critical',
      subject: entry.id,
      owner: entry.owner ?? null,
      runwayDays: null,
      message: `${type === 'runway-page' ? 'PAGE: ' : ''}AI Gateway balance and runway unknown, check read-gateway-credits (/v1/credits, ${reason}). A valid balance from the last 72 hours is required.`,
    }));
  }
  const findings = [];
  if (runwayDays !== null && runwayDays < t.runwayAlertDays) {
    findings.push({
      fingerprint: `spend-runway:${entry.id}`,
      type: 'runway',
      severity: runwayDays < t.expiryWarnDays ? 'critical' : 'high',
      subject: entry.id,
      owner: entry.owner ?? null,
      runwayDays: round(runwayDays, 1),
      message: `${entry.label ?? entry.id}: $${round(balance)} left at $${round(burn.value)}/day (${burn.source}) is ${round(runwayDays, 1)} days of runway, under ${t.runwayAlertDays}.`,
    });
  }
  if (runwayDays !== null && runwayDays < t.runwayPageDays) {
    findings.push({
      fingerprint: `spend-runway-page:${entry.id}`,
      type: 'runway-page',
      severity: 'critical',
      subject: entry.id,
      owner: entry.owner ?? null,
      runwayDays: round(runwayDays, 1),
      message: `PAGE: ${entry.label ?? entry.id} has ${round(runwayDays, 1)} days of runway, under ${t.runwayPageDays}. Confirm model failover to the other provider is live before it hits zero.`,
    });
  }

  return findings;
}
