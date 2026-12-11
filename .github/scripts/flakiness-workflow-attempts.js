function workflowRerunFocus(env) {
  const id = Number(env.FLAKY_CI_RUN_ID);
  const run_attempt = Number(env.FLAKY_CI_RUN_ATTEMPT);
  if (
    Number.isSafeInteger(id) &&
    id > 0 &&
    Number.isSafeInteger(run_attempt) &&
    run_attempt > 1
  )
    return { id, run_attempt };
}

async function fetchAttemptJobs(request, runPath, attempt) {
  const jobs = [];
  const perPage = 100;
  for (let page = 1; ; page++) {
    const data = await request(
      `${runPath}/attempts/${attempt}/jobs?per_page=${perPage}&page=${page}`
    );
    if (!Array.isArray(data.jobs))
      throw new Error('Missing workflow attempt jobs');
    jobs.push(
      ...data.jobs.filter(
        job => job.run_attempt == null || job.run_attempt === attempt
      )
    );
    if (data.jobs.length < perPage || page * perPage >= data.total_count) {
      return jobs;
    }
  }
}

function compareAttemptExecutions(attempts) {
  const latest = new Map();
  const recoveries = [];
  for (const [index, executions] of attempts.entries()) {
    const attempt = index + 1;
    const unique = new Map();
    for (const execution of executions) {
      const key = JSON.stringify([execution.job, execution.step ?? null]);
      unique.set(key, unique.has(key) ? null : execution);
    }
    for (const [key, execution] of unique) {
      const previous = latest.get(key);
      if (!execution) {
        latest.delete(key);
        continue;
      }
      if (
        execution.step &&
        previous?.conclusion === 'failure' &&
        execution.conclusion === 'success'
      ) {
        recoveries.push({
          key,
          job: execution.job,
          step: execution.step,
          failedAttempt: previous.attempt,
          passedAttempt: attempt,
        });
      }
      latest.set(key, { ...execution, attempt });
    }
  }
  return { latest, recoveries };
}

module.exports = {
  fetchAttemptJobs,
  compareAttemptExecutions,
  workflowRerunFocus,
};
