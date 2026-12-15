import {
  attributeStructuralSource,
  STRUCTURAL_FAILURE_STEP,
  selectCiFastEvidenceJobs,
  structuralNodeFingerprint,
} from './merge-group-ahead-attribution.mjs';

// The current log is only consumed for a failing `ci-fast (remaining)` job.
// The ahead log is also read when that job SUCCEEDED (JOV-8760): an ahead run
// that failed in another job still proves, through its successful structural
// timings table, that this group's failing commands passed on the base —
// skipping the successful log left every such group waiting unattributed.
export function ciFastRemainingLog(
  repository,
  jobs,
  gh,
  { includeSuccessful = false } = {}
) {
  // Per-job entries: the structural matrix legs (ci-fast (structural core
  // N/2)) carry the same evidence as ci-fast (remaining), and each failed
  // job's log must stay separable for the per-job evidence rule.
  const selected = selectCiFastEvidenceJobs(jobs, { includeSuccessful });
  if (!selected.length) return null;
  return selected.map(job => ({
    name: job.name,
    log: gh(['api', `repos/${repository}/actions/jobs/${job.id}/logs`]),
  }));
}

export function readStructuralSource(
  repository,
  run,
  jobs,
  baseSha,
  sourceHeadSha,
  gh,
  ghJson
) {
  const failed = jobs.filter(job =>
    job?.steps?.some(
      step =>
        step.name === STRUCTURAL_FAILURE_STEP && step.conclusion === 'failure'
    )
  );
  if (run.conclusion !== 'failure' || failed.length !== 1) return null;
  const [job] = selectCiFastEvidenceJobs(failed);
  if (!job || !/^[0-9a-f]{40}$/.test(sourceHeadSha)) return null;
  try {
    const fingerprint = structuralNodeFingerprint(
      gh([
        'api',
        '--allow-escape-sequences',
        `repos/${repository}/actions/jobs/${job.id}/logs`,
      ])
    );
    if (!fingerprint) return null;
    const compare = sha =>
      ghJson(['api', `repos/${repository}/compare/${baseSha}...${sha}`]);
    return attributeStructuralSource({
      fingerprint,
      sourceComparison: compare(sourceHeadSha),
      groupComparison: compare(run.head_sha),
      baseSha,
      sourceHeadSha,
      groupHeadSha: run.head_sha,
    });
  } catch {
    return null;
  }
}

// Is the group's base on main, and how did the CI run of the group ahead end?
// Any unreadable answer returns {} (attributable), the pre-existing behavior.
export function readAheadGroup(repository, baseSha, ghJson, ciWorkflowId) {
  try {
    const compare = ghJson([
      'api',
      `repos/${repository}/compare/${baseSha}...main`,
    ]);
    if (
      !['ahead', 'identical', 'behind', 'diverged'].includes(compare?.status)
    ) {
      return {};
    }
    if (compare.status === 'ahead' || compare.status === 'identical') {
      return { baseOnMain: true };
    }
    const runs = ghJson([
      'api',
      `repos/${repository}/actions/runs?head_sha=${baseSha}&event=merge_group&per_page=20`,
    ]).workflow_runs;
    if (!Array.isArray(runs)) return {};
    const ahead = runs
      .filter(item => item?.workflow_id === ciWorkflowId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    return {
      baseOnMain: false,
      aheadConclusion: ahead?.conclusion ?? null,
      aheadRunId: Number.isSafeInteger(ahead?.id) ? ahead.id : null,
    };
  } catch {
    return {};
  }
}
