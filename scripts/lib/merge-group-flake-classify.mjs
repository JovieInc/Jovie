/**
 * Classify a merge-group CI failure as flake or real — JOV-16637.
 *
 * Evidence, in order:
 * 1. Same-SHA retry: attempt 1 failed and a later attempt of the same run
 *    succeeded on the same head SHA.
 * 2. Cross-run history: the same failed subject already flipped on this SHA,
 *    or it both failed and passed on this SHA in the ledger window.
 * 3. Otherwise the failure is real and stays red.
 *
 * Security, payments, login, and checkout tests are never quarantined.
 * A flake on those paths files a fix issue instead.
 */

export const CLASSIFY_SCHEMA = 'jovie-merge-group-flake/v1';
export const PROTECTED_TEST =
  /(?:^|[\/_.-])(?:security|payments?|billing|stripe|checkout|login|signin|sign-in|signup|auth)(?:[\/_.-]|$)/i;

const FLAKY = new Set(['failure', 'timed_out']);

export function isProtectedTest(pathOrSubject) {
  return PROTECTED_TEST.test(String(pathOrSubject ?? ''));
}

function subjectsOf(run) {
  const listed = [...(run?.failedSubjects ?? []), run?.testFile].filter(
    value => typeof value === 'string' && value.trim()
  );
  return [...new Set(listed)];
}

function historyFor(history, subject, headSha) {
  const rows = (history ?? []).filter(
    row =>
      row &&
      (row.subject === subject || row.testFile === subject) &&
      (!headSha || row.headSha === headSha)
  );
  const failed = rows.some(row => FLAKY.has(row.conclusion));
  const passed = rows.some(row => row.conclusion === 'success');
  const flipped = rows.some(row => row.flipped === true);
  return { failed, passed, flipped, n: rows.length };
}

/**
 * @param {{
 *   headSha: string,
 *   conclusion: string,
 *   runAttempt?: number,
 *   attempt1Conclusion?: string | null,
 *   laterAttemptConclusion?: string | null,
 *   failedSubjects?: string[],
 *   testFile?: string | null,
 *   history?: Array<{headSha?: string, subject?: string, testFile?: string, conclusion?: string, flipped?: boolean}>,
 * }} input
 */
export function classifyMergeGroupFailure(input) {
  const headSha = input?.headSha ?? null;
  const subjects = subjectsOf(input);
  const protectedSubjects = subjects.filter(isProtectedTest);
  const sameShaRetry =
    FLAKY.has(input?.attempt1Conclusion ?? input?.conclusion) &&
    input?.laterAttemptConclusion === 'success';
  const crossRun = subjects.some(subject => {
    const seen = historyFor(input?.history, subject, headSha);
    return seen.flipped || (seen.failed && seen.passed);
  });
  const flake = Boolean(sameShaRetry || crossRun);
  const kind = flake ? 'flake' : FLAKY.has(input?.conclusion) ? 'real' : 'pass';
  const protectedHit = protectedSubjects.length > 0;
  let action = 'none';
  if (kind === 'flake' && protectedHit) action = 'fix';
  else if (kind === 'flake') action = 'quarantine';
  else if (kind === 'real' && protectedHit) action = 'fix';
  else if (kind === 'real') action = 'keep-red';
  return {
    schema: CLASSIFY_SCHEMA,
    headSha,
    kind,
    action,
    sameShaRetry,
    crossRun,
    protected: protectedHit,
    protectedSubjects,
    subjects,
    reason: sameShaRetry
      ? 'same-sha-retry'
      : crossRun
        ? 'cross-run-history'
        : kind === 'real'
          ? 'failed-every-observed-try'
          : 'not-a-failure',
  };
}

/** Share of the merge-group failure rate that was flakes. */
export function flakeShare({
  success = 0,
  failure = 0,
  flakeFailures = 0,
} = {}) {
  const decided = success + failure;
  const rate = decided > 0 ? failure / decided : null;
  const flakeOfFailures = failure > 0 ? flakeFailures / failure : null;
  const flakeOfDecided = decided > 0 ? flakeFailures / decided : null;
  return {
    schema: CLASSIFY_SCHEMA,
    success,
    failure,
    decided,
    flakeFailures,
    failureRate: rate,
    flakeShareOfFailures: flakeOfFailures,
    flakeShareOfDecided: flakeOfDecided,
  };
}

export function quarantineDeadline(now = Date.now(), days = 14) {
  return new Date(now + days * 86400000).toISOString().slice(0, 10);
}
