import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RECEIPT_SCHEMA } from './live.mjs';

const MAX_RECEIPT_AGE_MS = 6 * 24 * 60 * 60 * 1000;

/** @param {{ previous?: unknown, now?: Date, weekday?: string, force?: boolean }} options */
export function shouldRun({ previous, now = new Date(), weekday, force }) {
  if (force) return true;
  if (weekday) return String(now.getUTCDay() || 7) === weekday;

  const receipts = Array.isArray(previous) ? previous : [previous];
  return !receipts.some(receipt => {
    if (receipt?.schema !== RECEIPT_SCHEMA || !receipt.results?.length) {
      return false;
    }
    // Receipts from before the cadence change had results but no status.
    if (receipt.status !== undefined && receipt.status !== 'executed') {
      return false;
    }
    const age = now.getTime() - Date.parse(receipt.ranAt);
    return age >= 0 && age <= MAX_RECEIPT_AGE_MS;
  });
}

function main(previousPath, skippedPath) {
  const previous = existsSync(previousPath)
    ? JSON.parse(readFileSync(previousPath, 'utf8'))
    : undefined;
  const now = new Date();
  const run = shouldRun({
    previous,
    now,
    weekday: process.env.WEEKDAY,
    force: process.env.FORCE_EVAL === 'true',
  });
  if (!run) {
    const receipt = {
      schema: RECEIPT_SCHEMA,
      status: 'skipped-not-due',
      ranAt: now.toISOString(),
    };
    writeFileSync(skippedPath, JSON.stringify(receipt, null, 2) + '\n');
  }
  console.log(`run=${run}`);
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv[2], process.argv[3]);
