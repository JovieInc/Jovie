// JOV-18258: a merge group runs its three upstream summaries as steps of the
// PR Ready job, so the group waits for one runner after its last test job.
// Readers that attribute a failure work on job names. This splits PR Ready back
// into one record per summary, so their rules stay the same for both shapes.
// Python port: scripts/lanes/queue_breaker_evidence.py.

export const FOLDED_SUMMARIES = Object.freeze([
  'ci-fast (structural lanes)',
  'ci-fast',
  'Product Lane Receipt',
]);
const READY_JOB = 'PR Ready';
const FAST_STEP = 'Require every ci-fast lane group to pass';
const READY_STEP = 'Evaluate combined-head checks';
const RUNNER_STEP = /^(?:Set up job|Set up runner)$/;

function conclusionOf(steps) {
  const seen = new Set(steps.map(step => step?.conclusion));
  for (const conclusion of ['failure', 'cancelled', 'success'])
    if (seen.has(conclusion)) return conclusion;
  return seen.has(null) || seen.has(undefined) ? null : 'skipped';
}

function splitReady(job) {
  const steps = Array.isArray(job?.steps) ? job.steps : [];
  const fast = steps.findIndex(step => step?.name === FAST_STEP);
  const ready = steps.findIndex(step => step?.name === READY_STEP);
  if (job?.name !== READY_JOB || fast < 0 || ready < fast) return null;
  const runner = steps
    .slice(0, fast)
    .filter(step => RUNNER_STEP.test(step?.name));
  const parts = [
    steps.slice(0, fast).filter(step => !runner.includes(step)),
    steps.slice(fast, fast + 1),
    steps.slice(fast + 1, ready),
  ];
  const own = [...runner, ...steps.slice(ready)];
  const others = own_ =>
    steps.filter(step => !own_.includes(step)).map(step => step.name);
  return [
    ...parts.map((part, index) => ({
      ...job,
      name: FOLDED_SUMMARIES[index],
      conclusion: conclusionOf(part),
      steps: part,
      foreignSteps: others(part),
    })),
    { ...job, steps: own, foreignSteps: others(own) },
  ];
}

/** One record per summary. Jobs from before the fold come back unchanged. */
export function expandFoldedSummaries(jobs) {
  if (!Array.isArray(jobs)) return jobs;
  const split = new Map(jobs.map(job => [job, splitReady(job)]));
  if (![...split.values()].some(Boolean)) return jobs;
  return jobs.flatMap(
    job =>
      split.get(job) ??
      (FOLDED_SUMMARIES.includes(job?.name) && job.conclusion === 'skipped'
        ? []
        : [job])
  );
}

/**
 * The part of a shared PR Ready log that belongs to one summary. `gh run view
 * --log` puts the step name in the second column. A line without a known step
 * stays, so an unreadable log never proves more than it did.
 */
export function summaryLog(job, log) {
  if (!job?.foreignSteps?.length || typeof log !== 'string') return log;
  const foreign = new Set(job.foreignSteps);
  return log
    .split('\n')
    .filter(line => !foreign.has(line.split('\t', 3)[1]))
    .join('\n');
}
