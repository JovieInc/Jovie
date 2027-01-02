import { billingCyclePeriodKey, isBillingCycleClosed } from './spend-guard.mjs';

/** Matches ops/registry/vercel-projects.json budget.cycleStartDay. */
export const VERCEL_BILLING_CYCLE_START_DAY = 15;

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

/**
 * Cycle a billing-cycle snapshot belongs to. Prefer an explicit snapshot
 * periodKey; otherwise derive it from observedAt, then the cap's stored key.
 * The committed vercel-team-usage snapshot omitted periodKey, so JOV-17193
 * kept the Dec 7 $251.79 reading and re-fired JOV-18491 on the new cycle.
 */
export function snapshotBillingPeriodKey(entry, observed) {
  if (observed?.periodKey) return observed.periodKey;
  const observedAtMs = Date.parse(observed?.observedAt);
  if (Number.isFinite(observedAtMs)) {
    return billingCyclePeriodKey(
      new Date(observedAtMs),
      VERCEL_BILLING_CYCLE_START_DAY
    );
  }
  return entry.cap?.periodKey ?? null;
}

/** Billing-cycle snapshots must name their cycle so a closed reading cannot linger. */
export function billingCycleSnapshotErrors(entry) {
  if (entry.cap?.period !== 'billing-cycle' || !entry.snapshot) return [];
  if (entry.snapshot.periodKey) return [];
  return [`${entry.id}: billing-cycle snapshot.periodKey is required`];
}

/** Drop closed-cycle snapshots so cap remediation tracks the active period (JOV-17193, JOV-18491). */
export function capSpendObservation(entry, observed, current, nowMs) {
  if (entry.cap?.period !== 'billing-cycle') return observed;
  const now = new Date(nowMs);
  const active = billingCyclePeriodKey(now, VERCEL_BILLING_CYCLE_START_DAY);
  if (!observed) return current ?? null;
  const observedKey = snapshotBillingPeriodKey(entry, observed);
  const closed = observedKey ? isBillingCycleClosed(observedKey, now) : false;
  const staleCycle = Boolean(observedKey && observedKey !== active);
  if (closed || staleCycle) return current ?? null;
  return observed;
}

export function billingCapPeriodKey(entry, capObserved, nowMs) {
  if (entry.cap?.period === 'billing-cycle') {
    return billingCyclePeriodKey(
      new Date(nowMs),
      VERCEL_BILLING_CYCLE_START_DAY
    );
  }
  return (
    capObserved?.periodKey ?? entry.cap.periodKey ?? entry.cap.period ?? 'cap'
  );
}

/** Cap spend percent for alerting; closed-cycle snapshots are dropped (JOV-17193). */
export function capSpendMetrics(entry, observed, current, nowMs) {
  const capObserved = capSpendObservation(entry, observed, current, nowMs);
  const capUsd = entry.cap?.amountUsd ?? null;
  const spent = capObserved?.spentUsd ?? null;
  const percent =
    Number.isFinite(capUsd) && Number.isFinite(spent)
      ? (spent / capUsd) * 100
      : null;
  return { capObserved, capUsd, spent, percent };
}

export function capSpendFindingPayloads(
  entry,
  metrics,
  nowMs,
  thresholds,
  round
) {
  if (metrics.percent === null) return [];
  const crossed = [...(entry.cap.alertPercents ?? thresholds.capAlertPercents)]
    .sort((a, b) => b - a)
    .find(level => metrics.percent >= level);
  if (crossed === undefined) return [];
  const capPeriodKey = billingCapPeriodKey(entry, metrics.capObserved, nowMs);
  return [
    {
      fingerprint: `spend-cap:${entry.id}:${capPeriodKey}:${crossed}`,
      type: 'cap',
      severity: crossed >= 100 ? 'critical' : crossed >= 80 ? 'high' : 'medium',
      subject: entry.id,
      owner: entry.owner ?? null,
      capPercent: round(metrics.percent, 1),
      message: `${entry.label ?? entry.id}: $${round(metrics.spent)} of $${metrics.capUsd} ${entry.cap.period ?? ''} cap (${round(metrics.percent, 1)}%) crossed ${crossed}%.`,
    },
  ];
}

/** Live read uses measured slope; snapshot-only uses declared burn (JOV-8768). */
export function runwayBurn(entry, current, burnRate) {
  if (current) return burnRate(entry, current);
  const declared = entry.burnPerDayUsd;
  if (declared?.value == null) return null;
  return {
    value: declared.value,
    source: declared.source ?? 'declared',
    windowDays: null,
  };
}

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
    return [
      {
        fingerprint: `spend-runway:${entry.id}`,
        type: 'runway',
        severity: 'critical',
        subject: entry.id,
        owner: entry.owner ?? null,
        runwayDays: null,
        message: `AI Gateway balance and runway unknown, check read-gateway-credits (/v1/credits, ${reason}). A valid balance from the last 72 hours is required.`,
      },
    ];
  }
  if (runwayDays === null || runwayDays >= t.runwayAlertDays) return [];

  const page = runwayDays < t.runwayPageDays;
  const severity = page || runwayDays < t.expiryWarnDays ? 'critical' : 'high';
  const prefix = page ? 'PAGE: ' : '';
  const pageNote = page
    ? ` Confirm model failover to the other provider is live before it hits zero (under ${t.runwayPageDays} days).`
    : '';
  return [
    {
      fingerprint: `spend-runway:${entry.id}`,
      type: page ? 'runway-page' : 'runway',
      severity,
      subject: entry.id,
      owner: entry.owner ?? null,
      runwayDays: round(runwayDays, 1),
      message: `${prefix}${entry.label ?? entry.id}: $${round(balance)} left at $${round(burn.value)}/day (${burn.source}) is ${round(runwayDays, 1)} days of runway, under ${t.runwayAlertDays}.${pageNote}`,
    },
  ];
}
