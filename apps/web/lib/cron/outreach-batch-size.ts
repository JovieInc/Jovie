/**
 * How many outreach emails the `frequent` cron may send in what is left of
 * its 50-second working budget: none under 10 s, 5 under 20 s, else 10.
 */
export function getOutreachBatchSize(
  startTime: number,
  now: number = Date.now()
): number {
  const remainingMs = 50_000 - (now - startTime);
  if (remainingMs <= 10_000) {
    return 0;
  }
  if (remainingMs <= 20_000) {
    return 5;
  }
  return 10;
}
