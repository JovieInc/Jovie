/**
 * Frequent-cron entry for a saved customer-voice handoff.
 *
 * This file does not import the database module. The cron route can load it
 * without another mock in the frequent tests, which are already at the
 * vi.mock ceiling. The server module loads only when the job actually runs
 * in production.
 */

export async function customerVoiceHandoffFrequentJob(
  startedAtMs: number,
  now = new Date()
): Promise<Record<string, unknown>> {
  if (process.env.VERCEL_ENV !== 'production') {
    return {
      skipped: true,
      reason: 'not-production',
      summerCalls: 0,
      reportCalls: 0,
    };
  }
  const { customerVoiceHandoffRetryCronJob } = await import(
    './handoff-retry.server'
  );
  return customerVoiceHandoffRetryCronJob({
    now,
    remainingMs: Math.max(0, 60_000 - (Date.now() - startedAtMs)),
  });
}
