import {
  a11yExecutionSatisfied,
  storybookA11yJobs,
} from './post-merge-a11y-execution.mjs';

export const POLL_MS = 30_000;
export const APPEARANCE_GRACE_SECONDS = 180;

export function classifySuite({
  suite,
  run,
  requiredByPath,
  waitedForAppearance,
  jobs,
  releaseChangedFiles,
}) {
  if (run) {
    if (run.status !== 'completed') {
      return {
        id: suite.id,
        name: suite.name,
        verdict: 'WAIT',
        reason: `${suite.id}_in_flight`,
        runId: run.id,
        status: run.status,
      };
    }
    if (run.conclusion === 'success') {
      if (
        suite.id === 'a11y' &&
        requiredByPath &&
        Array.isArray(jobs) &&
        !a11yExecutionSatisfied({
          jobs,
          changedFiles: releaseChangedFiles ?? [],
        })
      ) {
        const shards = storybookA11yJobs(jobs);
        const reason =
          shards.length > 0 && shards.every(job => job.conclusion === 'skipped')
            ? 'a11y_shards_skipped'
            : 'a11y_not_executed';
        return {
          id: suite.id,
          name: suite.name,
          verdict: 'FAIL',
          reason,
          runId: run.id,
          conclusion: run.conclusion,
        };
      }
      return {
        id: suite.id,
        name: suite.name,
        verdict: 'PASS',
        reason: `${suite.id}_success`,
        runId: run.id,
        conclusion: run.conclusion,
      };
    }
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'FAIL',
      reason: `${suite.id}_${run.conclusion || 'unknown'}`,
      runId: run.id,
      conclusion: run.conclusion ?? null,
    };
  }
  if (!requiredByPath) {
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'SKIP',
      reason: `${suite.id}_not_applicable`,
    };
  }
  if (!waitedForAppearance) {
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'WAIT',
      reason: `${suite.id}_awaiting_run`,
    };
  }
  return {
    id: suite.id,
    name: suite.name,
    verdict: 'FAIL',
    reason: `${suite.id}_missing`,
  };
}

export function decideSuites(results) {
  const failed = results.filter(result => result.verdict === 'FAIL');
  if (failed.length > 0) {
    return {
      verdict: 'FAIL',
      reason: failed.map(result => result.reason).join(','),
      results,
    };
  }
  const waiting = results.filter(result => result.verdict === 'WAIT');
  if (waiting.length > 0) {
    return {
      verdict: 'WAIT',
      reason: waiting.map(result => result.reason).join(','),
      results,
    };
  }
  return {
    verdict: 'PASS',
    reason: 'required_suites_green_or_skipped',
    results,
  };
}

export async function waitForSuites({
  readSnapshot,
  waitSeconds,
  appearanceGraceSeconds = APPEARANCE_GRACE_SECONDS,
  pollMs = POLL_MS,
  sleep,
  now = () => Date.now(),
}) {
  const budgetMs = Math.max(0, Number(waitSeconds) || 0) * 1000;
  const deadline = now() + budgetMs;
  const appearanceDeadline = now() + appearanceGraceSeconds * 1000;
  for (;;) {
    const snapshot = await readSnapshot();
    const waitedForAppearance =
      budgetMs === 0 || now() >= appearanceDeadline || now() >= deadline;
    const results = snapshot.suites.map(entry =>
      classifySuite({
        suite: entry.suite,
        run: entry.run,
        requiredByPath: entry.requiredByPath,
        waitedForAppearance,
        jobs: entry.jobs ?? undefined,
        releaseChangedFiles: entry.releaseChangedFiles,
      })
    );
    const decision = decideSuites(results);
    if (decision.verdict !== 'WAIT') return decision;
    if (now() >= deadline) {
      return {
        verdict: 'FAIL',
        reason: `wait_budget_spent:${decision.reason}`,
        results,
      };
    }
    const left = deadline - now();
    await sleep(Math.min(pollMs, left));
  }
}
