/**
 * Durable usage-ledger file I/O (JOV-16313). Writers call appendUsageLedgerEvent;
 * readers use usage-ledger-admission.mjs. Never seeds missing files.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  appendUsageEvent,
  createEmptyLedger,
  LEDGER_SCHEMA,
} from './usage-ledger.mjs';

export const USAGE_LEDGER_FILE = 'usage-ledger.json';

export function usageLedgerPath(lanesStateDir) {
  return join(lanesStateDir, USAGE_LEDGER_FILE);
}

export function loadUsageLedger(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return data?.schema === LEDGER_SCHEMA ? data : null;
  } catch {
    return null;
  }
}

function saveUsageLedger(path, ledger) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(ledger));
  renameSync(tmp, path);
}

/**
 * @returns {{ ledger: object, applied: boolean, duplicate: boolean, event?: object }}
 */
export function appendUsageLedgerEvent(path, event, options = {}) {
  const base = loadUsageLedger(path) ?? createEmptyLedger();
  const result = appendUsageEvent(base, event, options);
  if (result.applied) saveUsageLedger(path, result.ledger);
  return result;
}
