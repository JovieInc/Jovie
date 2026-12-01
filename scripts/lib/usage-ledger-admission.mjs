/**
 * Read-only usage-ledger admission for Summer (JOV-16313). Does not replace
 * codex-accounts.json or doctor capacity evidence; attaches optional pools.
 *
 * @typedef {{ lanesStateDir?: string, nowMs?: number, maxAgeMs?: number }} UsageLedgerAdmissionOptions
 * @typedef {{ provider: string, accountId: string, pool: string, maxAgeMs?: number, staleRead?: boolean }} UsageLedgerPoolLookup
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';
import {
  LEDGER_SCHEMA,
  projectOvieUsagePools,
  readPoolState,
} from './usage-ledger.mjs';
import { loadUsageLedger, USAGE_LEDGER_FILE } from './usage-ledger-store.mjs';

export const USAGE_LEDGER_MAX_AGE_MS = 60 * 60 * 1000;

/** @param {UsageLedgerAdmissionOptions} [options] */
export function readUsageLedgerFile(options = {}) {
  const {
    lanesStateDir,
    nowMs = Date.now(),
    maxAgeMs = USAGE_LEDGER_MAX_AGE_MS,
  } = options;
  if (typeof lanesStateDir !== 'string' || !lanesStateDir) {
    return null;
  }
  const path = join(lanesStateDir, USAGE_LEDGER_FILE);
  let observedAtMs;
  try {
    observedAtMs = statSync(path).mtimeMs;
    if (
      !Number.isFinite(observedAtMs) ||
      observedAtMs > nowMs + 60_000 ||
      nowMs - observedAtMs > maxAgeMs
    ) {
      return null;
    }
  } catch {
    return null;
  }
  const ledger = loadUsageLedger(path);
  if (!ledger || ledger.schema !== LEDGER_SCHEMA) return null;
  return { path, ledger, observedAtMs };
}

/** @param {UsageLedgerAdmissionOptions} [options] */
export function readUsageLedgerAdmission(options = {}) {
  const loaded = readUsageLedgerFile(options);
  if (!loaded) return null;
  const nowMs = options.nowMs ?? Date.now();
  const projection = projectOvieUsagePools(loaded.ledger, { now: nowMs });
  return {
    ledgerPath: loaded.path,
    ledgerObservedAt: new Date(loaded.observedAtMs).toISOString(),
    projection,
    readPoolState: (lookup = /** @type {UsageLedgerPoolLookup} */ ({})) => {
      const { provider, accountId, pool, maxAgeMs, staleRead } = lookup;
      return readPoolState(loaded.ledger, {
        provider,
        accountId,
        pool,
        now: nowMs,
        maxAgeMs: maxAgeMs ?? USAGE_LEDGER_MAX_AGE_MS,
        staleRead,
      });
    },
  };
}

/** @param {UsageLedgerAdmissionOptions} [options] */
export function augmentLanesCapacity(capacity, options = {}) {
  if (!capacity) return capacity;
  const admission = readUsageLedgerAdmission(options);
  return {
    ...capacity,
    usagePools: admission?.projection ?? null,
    usageLedgerObservedAt: admission?.ledgerObservedAt ?? null,
  };
}
