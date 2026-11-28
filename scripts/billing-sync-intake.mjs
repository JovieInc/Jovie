#!/usr/bin/env node

import {
  closeLinearIssueByFingerprint,
  logRemediationDryRun,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from './lib/linear-issue-intake.mjs';
import { withLinearRateLimitRetry } from './lib/linear-rate-limit-retry.mjs';

export const BILLING_SYNC_STALE_KEY = 'billing-sync-stale';
const STALE_MS = 36 * 60 * 60 * 1000;
const STUCK_MS = 2 * 60 * 60 * 1000;

export function planBillingSyncIntake({
  lastReconciliationAt = null,
  lastReconciliationSuccess = null,
  oldestUnprocessedAt = null,
  unprocessedWebhooks = 0,
  now = Date.now(),
} = {}) {
  const last = lastReconciliationAt ? Date.parse(lastReconciliationAt) : NaN;
  const oldest = oldestUnprocessedAt ? Date.parse(oldestUnprocessedAt) : NaN;
  const reconciliationStale = !Number.isFinite(last) || now - last > STALE_MS;
  const reconciliationFailed = lastReconciliationSuccess === false;
  const webhooksStuck =
    Number(unprocessedWebhooks) > 0 &&
    Number.isFinite(oldest) &&
    now - oldest > STUCK_MS;
  if (reconciliationStale || reconciliationFailed || webhooksStuck) {
    return {
      action: 'upsert',
      key: BILLING_SYNC_STALE_KEY,
      reconciliationStale,
      reconciliationFailed,
      webhooksStuck,
      unprocessedWebhooks: Number(unprocessedWebhooks) || 0,
    };
  }
  return {
    action: 'resolve',
    key: BILLING_SYNC_STALE_KEY,
    reconciliationStale: false,
    reconciliationFailed: false,
    webhooksStuck: false,
    unprocessedWebhooks: Number(unprocessedWebhooks) || 0,
  };
}

/**
 * @param {{ action: string, key: string, reconciliationStale?: boolean, reconciliationFailed?: boolean, webhooksStuck?: boolean, unprocessedWebhooks?: number }} plan
 * @param {{ runId?: string, fetchImpl?: typeof fetch }} [options]
 */
export async function applyBillingSyncPlan(plan, { runId, fetchImpl } = {}) {
  if (!remediationTriggersEnabled()) {
    return logRemediationDryRun({
      action: plan.action === 'resolve' ? 'resolve' : 'upsert',
      key: plan.key,
      fingerprint: plan.key,
      reconciliationStale: plan.reconciliationStale,
      reconciliationFailed: plan.reconciliationFailed,
      webhooksStuck: plan.webhooksStuck,
      unprocessedWebhooks: plan.unprocessedWebhooks,
    });
  }
  if (plan.action === 'resolve') {
    return closeLinearIssueByFingerprint({
      fingerprint: plan.key,
      labelKey: plan.key,
      comment:
        'Billing reconciliation is under 36 hours old, its latest receipt is not a failed run, and no webhook has been unprocessed for more than 2 hours.',
      runId,
      fetchImpl,
    });
  }
  return upsertLinearIssueByTitleFingerprint({
    fingerprint: plan.key,
    labelKey: plan.key,
    title: `P1: billing sync is stale (${plan.key})`,
    description: [
      'Billing reconciliation heartbeat is older than 36 hours, the latest run failed, or unprocessed webhooks have been waiting more than 2 hours.',
      '',
      `- reconciliation stale: ${plan.reconciliationStale}`,
      `- reconciliation failed: ${plan.reconciliationFailed}`,
      `- webhooks stuck: ${plan.webhooksStuck}`,
      `- unprocessed webhooks: ${plan.unprocessedWebhooks}`,
    ].join('\n'),
    priority: 2,
    reopenTerminal: true,
    fetchImpl,
  });
}

const BACKLOG_TYPE_LIMIT = 20;
const EVENT_TYPE_PATTERN = /^[a-z0-9_.]{1,100}$/;

function countOf(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

function livemodeCounts(source) {
  return {
    live: countOf(source?.live),
    test: countOf(source?.test),
    unknown: countOf(source?.unknown),
  };
}

/**
 * Counts-only view of `unprocessedWebhookBreakdown` for the job log: event
 * type names and numbers, nothing else from the body. `reason` says whether
 * the endpoint omitted the breakdown or reported its read as failed (null).
 * @param {Record<string, unknown>} health
 */
export function summarizeWebhookBacklogForLog(health) {
  // Untrusted endpoint JSON: every field below is re-read through countOf.
  const breakdown = /** @type {Record<string, any> | null | undefined} */ (
    health?.unprocessedWebhookBreakdown
  );
  if (!breakdown || typeof breakdown !== 'object') {
    return {
      unprocessedWebhookBreakdown: null,
      reason: breakdown === null ? 'read_failed' : 'missing',
    };
  }
  const types = Array.isArray(breakdown.types) ? breakdown.types : [];
  return {
    unprocessedWebhookBreakdown: {
      total: countOf(breakdown.total),
      livemode: livemodeCounts(breakdown.livemode),
      typeCount: countOf(breakdown.typeCount),
      omittedTypeCount: countOf(breakdown.omittedTypeCount),
      omittedCount: countOf(breakdown.omittedCount),
      types: types.slice(0, BACKLOG_TYPE_LIMIT).map(entry => ({
        type:
          typeof entry?.type === 'string' && EVENT_TYPE_PATTERN.test(entry.type)
            ? entry.type
            : 'unrecognized',
        count: countOf(entry?.count),
        ...livemodeCounts(entry),
      })),
    },
  };
}

/**
 * Linear rate limits defer the signal (visible warning + job summary) instead
 * of failing the probe verdict; every other failure still throws.
 * The backlog breakdown is logged first, so the job shows it even when the
 * Linear write fails.
 * @param {{ env?: typeof process.env, fetchImpl?: typeof fetch, log?: (line: string) => void }} [options]
 */
export async function runBillingSyncIntake({
  env = process.env,
  fetchImpl,
  log = console.log,
} = {}) {
  const raw = env.BILLING_HEALTH_JSON || '{}';
  const health = JSON.parse(raw);
  log(JSON.stringify(summarizeWebhookBacklogForLog(health)));
  const metrics = health.metrics ?? health;
  const plan = planBillingSyncIntake({
    lastReconciliationAt: metrics.lastReconciliationAt ?? null,
    lastReconciliationSuccess: metrics.lastReconciliationSuccess ?? null,
    oldestUnprocessedAt: metrics.oldestUnprocessedWebhookAt ?? null,
    unprocessedWebhooks: metrics.unprocessedWebhookCount ?? 0,
  });
  const result = await withLinearRateLimitRetry(
    () =>
      applyBillingSyncPlan(plan, {
        runId: env.GITHUB_RUN_ID,
        fetchImpl,
      }),
    { label: 'billing sync stale probe' }
  );
  if (!result.ok) {
    throw new Error(`Billing sync intake failed: ${result.reason}`);
  }
  return result;
}

async function main() {
  console.log(JSON.stringify(await runBillingSyncIntake()));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
