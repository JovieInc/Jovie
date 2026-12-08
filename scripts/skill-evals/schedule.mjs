import { RECEIPT_SCHEMA } from './live.mjs';

const MAX_RECEIPT_AGE_MS = 6 * 24 * 60 * 60 * 1000;

/** @param {{ previous?: unknown, now?: Date, weekday?: string, force?: boolean }} options */
export function shouldRun({ previous, now = new Date(), weekday, force }) {
  if (force) return true;
  if (weekday) return String(now.getUTCDay() || 7) === weekday;

  const receipts = Array.isArray(previous) ? previous : [previous];
  if (
    receipts.some(
      receipt => receipt?.verdict === 'error' || receipt?.errors?.length
    )
  ) {
    return true;
  }
  return !receipts.some(receipt => {
    if (
      receipt?.schema !== RECEIPT_SCHEMA ||
      (!receipt.results?.length &&
        !(
          receipt.status === 'executed' &&
          Number.isSafeInteger(receipt.tasks) &&
          receipt.tasks > 0
        ))
    ) {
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
