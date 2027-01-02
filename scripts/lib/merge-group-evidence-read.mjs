import {
  attributeStructuralSource,
  STRUCTURAL_FAILURE_STEP,
  selectCiFastEvidenceJobs,
  structuralNodeFingerprint,
} from './merge-group-ahead-attribution.mjs';
import {
  expandFoldedSummaries,
  FOLDED_SUMMARIES,
  summaryLog,
} from './merge-group-folded-summaries.mjs';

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

// The same job may supply both classification evidence and the owner notice.
export function jobLogReader(repository, run, gh) {
  const logs = new Map();
  return id => {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Missing job id');
    if (!logs.has(id))
      logs.set(
        id,
        gh([
          'run',
          'view',
          String(run.id),
          '--repo',
          repository,
          '--job',
          String(id),
          '--log',
        ])
      );
    return logs.get(id);
  };
}

export function failureAnnotations(jobs, step, readAnnotations) {
  try {
    const notes = jobs
      .filter(job => failureSteps([job]).includes(step))
      .flatMap(readAnnotations)
      .filter(note => note?.annotation_level === 'failure');
    if (notes.some(note => typeof note.message !== 'string')) return '';
    return notes.map(note => note.message).join('\n');
  } catch {
    return '';
  }
}

// workflow_run job records expose display names, not YAML ids. The trusted
// sparse checkout has no ci.yml. A contract test compares these names with
// ci-merge-group-ready.needs in the checked-in workflow.
export const READY_INPUTS = [
  'Path Changes',
  'Merge Group Admission',
  'CI Risk Classifier',
  'Lockfile Specifier Preflight',
  'ci-fast (typecheck)',
  'ci-fast (remaining shard ${{ matrix.shard }}/3)',
  'ci-fast (profile browser)',
  'ci-fast (profile viewport sweep)',
  'ci-fast (structural python)',
  'ci-fast (structural web)',
  'ci-fast (structural lanes shard ${{ matrix.group }})',
  'Blog Content Qualification',
  'Unit Tests (${{ matrix.shard }})',
  'Exact-head Coverage',
  'Build + Layout (combined)',
  'Ovie Build (combined)',
  'Ovie Typecheck (combined)',
  'iOS Fast Unit + Coverage (combined)',
  'Mac Build + Test (combined)',
  'Cross-Product Integration (combined)',
  'Promptfoo Evals (deterministic)',
  'Golden Eval Set (deterministic)',
  'Secret Scan (gitleaks + trufflehog)',
  'Golden Path Lock',
  'Visual Snapshot Compare',
  'Visual Snapshot Compare (homepage)',
  'Visual Snapshot Compare (marketing DOM)',
  'Visual Snapshot Compare (marketing routes)',
  'Migration Guard',
  'Database Certification (isolated Neon)',
];

// Follow only the inputs of the step that failed. In particular, a failed
// Storybook shard participates through the cross-product lane check, never
// through that job's own model-free contracts or directly through PR Ready.
const webLane =
  /^(?:Unit Tests \(.+\)|(?:Build \+ Layout|Ovie Build|Ovie Typecheck) \(combined\))$/;
const nativeLane =
  /^(?:Mac Build \+ Test|iOS Fast Unit \+ Coverage) \(combined\)$/;
const fastRollup = 'Require every ci-fast lane group to pass';
const fastPrerequisites = new Set([
  'Lockfile Specifier Preflight',
  'Merge-group Dependency Workspace',
]);

function skippedLaneNotice(all, failed) {
  const skipped = all.some(
    input =>
      input.conclusion === 'skipped' &&
      (input.name === 'ci-fast (typecheck)' ||
        /^ci-fast \(remaining shard .+\/3\)$/.test(input.name))
  );
  if (!skipped) return;
  for (const job of failed) {
    if (!fastPrerequisites.has(job.name)) continue;
    const [step] = failureSteps([job]);
    if (step) return { job: job.name, line: `Failing step: ${step}` };
  }
}

const REPORTERS = new Map([
  [
    'Join exact lane results',
    name =>
      webLane.test(name) ||
      nativeLane.test(name) ||
      [
        'ci-fast',
        'Blog Content Qualification',
        'Cross-Product Integration (combined)',
      ].includes(name),
  ],
  [
    'Require every affected product lane',
    name =>
      webLane.test(name) ||
      nativeLane.test(name) ||
      /^Storybook Surface Matrix \(combined\)(?: \(\d+\))?$/.test(name),
  ],
  [fastRollup, name => /^ci-fast \(.+\)$/.test(name)],
  [
    'Require every remaining shard to pass',
    name => /^ci-fast \(remaining shard \d+\/\d+\)$/.test(name),
  ],
  [
    'Require every lanes coverage shard to pass',
    name => /^ci-fast \(structural lanes shard .+\)$/.test(name),
  ],
  [
    'Require every exact-head coverage shard',
    name => /^Exact-head Coverage shard \d+\/\d+$/.test(name),
  ],
]);

export function failureSteps(jobs) {
  return jobs.flatMap(job =>
    (job.steps ?? [])
      .filter(step => step?.conclusion === 'failure')
      .map(step => step.name)
  );
}

const gitStep =
  /^(?:Check ?out\b|Run actions\/checkout@|Run JovieInc\/ci\/actions\/(?:merge-group-checkout|git-retry)@|Fetch base-branch history|Prefetch coverage diff blobs|Start base-branch history fetch|Git (?:fetch|clone)\b)/i;
const denial =
  /\b(?:401|403|forbidden|unauthorized|authentication failed|invalid credentials|authorization failed|permission denied|access denied|bad credentials|could not read username|repository not found|sign[ -]?in|terminal prompts disabled|invalid username or token)\b/i;
const retryError =
  /^\[queue-checkout\] .+ failed after \d+ attempt\(s\)(?:; refusing to validate incomplete inputs\.)?$|^Process completed with exit code 75\.$/;
const transport =
  /^(?:fatal:|error:|git-retry).*(?:early EOF|connection (?:reset|timed out)|could not resolve host|failed to connect to \S+ port \d+|RPC failed|HTTP (?:500|502|503|504)|returned error: 5\d\d|remote end hung up unexpectedly|unexpected disconnect|index-pack failed)/i;

// actions/checkout ends a failed fetch with the git process line, not a code.
const exitSummary =
  /^(?:Process completed with exit code (?:1|124|128)\.|The process '\S*\/git' failed with exit code 128)$/;

export function checkoutTransportOnly(log) {
  if (!log) return false;
  let retry = false;
  for (const line of log.split('\n')) {
    // gh run view prefixes each line with the job, step and timestamp.
    const body = line
      .replace(/^(?:[^\t]*\t[^\t]*\t)?(?:\d{4}-\d\d-\d\dT[\d:.]+Z\s+)?/, '')
      .trim();
    if (denial.test(body)) return false;
    const error = body.replace(/^(?:##\[error\]|::error(?: [^\n]*?)?::)/, '');
    if (
      /^\[git-transport\] \S+ still failing after \d+ attempt\(s\)/.test(error)
    )
      continue;
    if (retryError.test(error) || transport.test(error)) retry = true;
    else if (
      (body !== error || /^(?:error|fatal):/i.test(body)) &&
      !exitSummary.test(error)
    )
      return false;
  }
  return retry;
}

export function blockingJobs(listed, readLog) {
  const all = expandFoldedSummaries(listed);
  const ready = all.find(job => job.name === 'PR Ready');
  if (ready?.conclusion === 'success') return { skip: true };
  const unknown = { jobs: [], blocker: 'unknown' };
  if (ready?.conclusion !== 'failure') return unknown;
  if (
    failureSteps([ready]).some(step => step !== 'Evaluate combined-head checks')
  )
    return unknown;
  const failed = all.filter(job => job.conclusion === 'failure');
  const pending = failed.filter(
    ({ name }) =>
      READY_INPUTS.includes(name) ||
      FOLDED_SUMMARIES.includes(name) ||
      /^Unit Tests \(.+\)$|^Visual Snapshot Compare \(marketing routes\) \(\d+\)$/.test(
        name
      )
  );
  const visited = new Set();
  const leaves = new Set();
  for (const job of pending) {
    if (visited.has(job)) continue;
    visited.add(job);
    const steps = failureSteps([job]);
    if (!steps.length) return unknown;
    for (const step of steps) {
      const reads = REPORTERS.get(step);
      if (!reads) {
        leaves.add(job);
        continue;
      }
      const upstream = failed.filter(
        input => input !== job && reads(input.name)
      );
      if (!upstream.length) {
        if (job.name !== 'ci-fast' || step !== fastRollup) return unknown;
        const ownerNotice = skippedLaneNotice(all, failed);
        return ownerNotice ? { ...unknown, ownerNotice } : unknown;
      }
      pending.push(...upstream);
    }
  }
  const jobs = [...visited];
  const causes = [...leaves];
  if (!causes.length) return unknown;
  const steps = failureSteps(causes).filter(step => !REPORTERS.has(step));
  if (!steps.every(step => gitStep.test(step))) {
    const product = causes.filter(job =>
      failureSteps([job]).some(step => !gitStep.test(step))
    );
    return {
      jobs,
      causes: product,
      blocker: steps.some(step => gitStep.test(step)) ? 'unproven' : undefined,
    };
  }
  try {
    if (
      causes.every(job =>
        checkoutTransportOnly(summaryLog(job, readLog(job.id)))
      )
    ) {
      return { jobs, causes, blocker: 'transport' };
    }
  } catch {
    // No proof of a transport-only failure. Keep the ordinary hold.
  }
  return { jobs, causes, blocker: 'unproven' };
}

/** The jobs a hold decides on: a failed CI run's blockers, else every job. */
export const selectJobs = (ciFailed, all, readLog) =>
  ciFailed ? blockingJobs(all, readLog) : { jobs: expandFoldedSummaries(all) };
