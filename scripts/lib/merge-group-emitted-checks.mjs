/**
 * JOV-17039: names GitHub check contexts merge-group CI may emit (workflow job
 * display names on merge_group). Branch protection pins five aggregates; this
 * helper proves merge-group producers are a superset of that list.
 */
import {
  jobName,
  jobsOn,
  loadPolicy,
  loadWorkflows,
  requiredContexts,
  requiredJobs,
} from './queue-parity.mjs';

const EVENT = 'merge_group';

/**
 * @param {string} [repoRoot]
 * @returns {string[]}
 */
export function listMergeGroupEmittedCheckNames(repoRoot = process.cwd()) {
  const workflows = loadWorkflows(repoRoot);
  const names = new Set();
  for (const { id, job } of jobsOn(workflows, EVENT).values()) {
    names.add(jobName(job, id, EVENT));
  }
  return [...names].sort();
}

/**
 * @param {string} [repoRoot]
 * @returns {{ ok: boolean, missing: string[], emitted: string[], required: string[] }}
 */
export function validateMergeGroupEmittedChecksSuperset(
  repoRoot = process.cwd()
) {
  const workflows = loadWorkflows(repoRoot);
  const emitted = listMergeGroupEmittedCheckNames(repoRoot);
  const emittedSet = new Set(emitted);
  const required = requiredContexts(repoRoot);
  const policy = loadPolicy(repoRoot);
  const { producers } = requiredJobs(
    workflows,
    required,
    EVENT,
    policy.statusProducers ?? {}
  );
  for (const context of required) {
    for (const key of producers.get(context) ?? []) {
      const [file, id] = key.split('#');
      const job = workflows.get(file)?.jobs?.[id];
      if (job) emittedSet.add(jobName(job, id, EVENT));
    }
  }
  const missing = required.filter(name => !emittedSet.has(name));
  return {
    ok: missing.length === 0,
    missing,
    emitted: [...emittedSet].sort(),
    required,
  };
}
