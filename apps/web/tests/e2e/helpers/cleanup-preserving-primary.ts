/**
 * Run every cleanup step of a canary walk without letting a cleanup failure
 * replace the walk's own error (JOV-16647).
 *
 * A `finally` that throws replaces whatever the `try` threw. The staging
 * claim-checkout walk hid an OTP sign-in timeout behind its cleanup's
 * billing-status 401 for a whole afternoon because of that. Here each step
 * runs independently; when the walk already failed, cleanup failures are
 * reported next to it and the walk's error stays the one Playwright shows.
 * When the walk passed, a cleanup failure is still a red result.
 */

/** Marker for "the walk body did not throw". */
export const NO_PRIMARY_ERROR: unique symbol = Symbol('no-primary-error');

export type CleanupStep = readonly [label: string, run: () => Promise<unknown>];

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runCleanupPreservingPrimary(
  primary: unknown,
  steps: readonly CleanupStep[],
  report: (message: string) => void = message => console.error(message)
): Promise<void> {
  const failures: { label: string; error: unknown }[] = [];
  for (const [label, run] of steps) {
    try {
      await run();
    } catch (error) {
      failures.push({ label, error });
    }
  }
  if (failures.length === 0) return;
  const summary = failures
    .map(failure => `${failure.label}: ${describeError(failure.error)}`)
    .join('; ');
  if (primary !== NO_PRIMARY_ERROR) {
    report(
      `Canary cleanup also failed after the walk's own error (that error is kept): ${summary}`
    );
    return;
  }
  throw new Error(`Canary cleanup failed: ${summary}`, {
    cause: failures[0]?.error,
  });
}
