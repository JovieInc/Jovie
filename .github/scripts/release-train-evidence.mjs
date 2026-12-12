import {
  completeRunListing,
  resolveStagingReleaseSource,
} from './staging-release-source.mjs';

const CI = { file: 'ci.yml', event: 'push' };
const STAGING = { file: 'staging-controller.yml', event: 'workflow_run' };
const SHA = /^[a-f0-9]{40}$/;
const ID = /^[1-9][0-9]*$/;
const STAGING_TITLE =
  /^([a-f0-9]{40}) from CI ([1-9][0-9]*) attempt ([1-9][0-9]*)$/;
const PAGE_SIZE = 100;
const MAX_API_READS = 16;
const MAX_ARTIFACT_READS = 4;

function requireEvidence(condition, reason) {
  if (!condition) throw new Error(reason);
}

function matchesRun(run, repository, { file, event }) {
  return (
    ID.test(String(run?.id)) &&
    ID.test(String(run.run_attempt)) &&
    ID.test(String(run.workflow_id)) &&
    SHA.test(run.head_sha) &&
    run.path === `.github/workflows/${file}` &&
    run.event === event &&
    run.head_branch === 'main' &&
    run.repository?.full_name === repository &&
    run.head_repository?.full_name === repository &&
    ID.test(String(run.repository.id)) &&
    run.head_repository.id === run.repository.id
  );
}

function listRuns(api, repository, workflow, { sha, success = true } = {}) {
  let route = `repos/${repository}/actions/workflows/${workflow.file}/runs?branch=main&event=${workflow.event}`;
  if (success) route += '&status=success';
  if (sha) route += `&head_sha=${sha}`;
  const listing = api(`${route}&per_page=${PAGE_SIZE}`);
  const { total_count: count, workflow_runs: runs } = listing ?? {};
  requireEvidence(
    Number.isSafeInteger(count) &&
      count >= 0 &&
      Array.isArray(runs) &&
      runs.length === Math.min(count, PAGE_SIZE) &&
      new Set(runs.map(run => String(run?.id))).size === runs.length &&
      runs.every(
        run =>
          matchesRun(run, repository, workflow) &&
          (!sha || run.head_sha === sha) &&
          (!success ||
            (run.status === 'completed' && run.conclusion === 'success'))
      ),
    'invalid upstream run listing'
  );
  return { runs, complete: count === runs.length };
}

function sealedCiReceipt({ run, repository, api, readArtifact }) {
  const root = `repos/${repository}/actions/runs/${run.id}`;
  const attempt = api(`${root}/attempts/${run.run_attempt}`);
  requireEvidence(
    matchesRun(attempt, repository, CI) &&
      attempt.id === run.id &&
      attempt.run_attempt === run.run_attempt &&
      attempt.workflow_id === run.workflow_id &&
      attempt.head_sha === run.head_sha &&
      attempt.repository.id === run.repository.id &&
      attempt.status === 'completed' &&
      attempt.conclusion === 'success',
    'source CI attempt mismatch'
  );
  const { artifacts } = completeRunListing(
    api,
    `${root}/artifacts?per_page=${PAGE_SIZE}`,
    'artifacts',
    'incomplete source CI artifact listing'
  );
  const name = `product-lane-release-${run.head_sha}-${run.run_attempt}`;
  const matches = artifacts.filter(artifact => artifact.name === name);
  if (matches.length === 0) return false;
  const [artifact] = matches;
  requireEvidence(
    matches.length === 1 &&
      artifact.expired === false &&
      artifact.workflow_run?.id === run.id &&
      artifact.workflow_run.repository_id === run.repository.id &&
      artifact.workflow_run.head_repository_id === run.head_repository.id &&
      artifact.workflow_run.head_sha === run.head_sha &&
      artifact.workflow_run.head_branch === 'main',
    'unavailable or ambiguous sealed CI artifact'
  );
  const receipt = readArtifact(artifact.id, 'release.json');
  requireEvidence(
    receipt?.provenance?.sha === run.head_sha &&
      receipt.releaseRouting?.sourceMainRunId === String(run.id) &&
      receipt.aggregatePassed === true &&
      Array.isArray(receipt.selectedLanes) &&
      receipt.selectedLanes.every(lane => typeof lane === 'string'),
    'sealed CI receipt mismatch'
  );
  return receipt.selectedLanes.includes('web');
}

function stagingSources(sha, { repository, api, readArtifact }) {
  const { runs, complete } = listRuns(api, repository, CI, { sha });
  requireEvidence(complete, 'incomplete exact CI run listing');
  return runs.filter(run =>
    sealedCiReceipt({ run, repository, api, readArtifact })
  );
}

function productionSources({ repository, api, readArtifact }) {
  const { runs, complete } = listRuns(api, repository, STAGING);
  const bySha = new Map();
  let oldestCreatedAt = Infinity;
  for (const run of runs) {
    const title = STAGING_TITLE.exec(run.display_title);
    requireEvidence(title, 'unrecognized staging source run-name');
    const [, sha, ciId, ciAttempt] = title;
    if (!complete) {
      const createdAt = Date.parse(run.created_at);
      requireEvidence(
        Number.isFinite(createdAt) && createdAt <= oldestCreatedAt,
        'unordered staging run listing'
      );
      oldestCreatedAt = createdAt;
    }
    if (!bySha.has(sha)) bySha.set(sha, []);
    bySha.get(sha).push({ run, ciId, ciAttempt });
  }

  return sha => {
    const candidates = bySha.get(sha) ?? [];
    if (!complete) {
      const ci = listRuns(api, repository, CI, { sha, success: false });
      const exactCiIds = new Set(ci.runs.map(run => String(run.id)));
      requireEvidence(
        ci.complete &&
          ci.runs.every(run => Date.parse(run.created_at) > oldestCreatedAt) &&
          candidates.every(({ ciId }) => exactCiIds.has(ciId)),
        'incomplete staging coverage for exact CI SHA'
      );
    }
    return candidates.flatMap(({ run, ciId, ciAttempt }) => {
      const evidence = resolveStagingReleaseSource({
        repository,
        trigger: run,
        api,
        readArtifact,
      });
      requireEvidence(
        evidence.sha === sha &&
          String(evidence.ci.id) === ciId &&
          String(evidence.ci.run_attempt) === ciAttempt,
        'staging receipt does not match discovered source'
      );
      return evidence.eligible ? [run] : [];
    });
  };
}

export function discoverCandidates({
  lane,
  repository,
  api,
  readArtifact,
  firstParent,
}) {
  requireEvidence(
    repository === 'JovieInc/Jovie' &&
      ['staging', 'production'].includes(lane) &&
      Array.isArray(firstParent) &&
      new Set(firstParent).size === firstParent.length &&
      firstParent.every(sha => typeof sha === 'string' && SHA.test(sha)),
    'invalid release evidence scope'
  );
  if (firstParent.length === 0) return [];

  const responses = new Map();
  let artifactReads = 0;
  const readers = {
    repository,
    api: route => {
      if (!responses.has(route)) {
        requireEvidence(
          responses.size < MAX_API_READS,
          'release evidence API budget exhausted'
        );
        responses.set(route, api(route));
      }
      return responses.get(route);
    },
    readArtifact: (id, name) => {
      requireEvidence(
        artifactReads++ < MAX_ARTIFACT_READS,
        'release evidence artifact budget exhausted'
      );
      return readArtifact(id, name);
    },
  };
  const sourceRuns =
    lane === 'staging'
      ? sha => stagingSources(sha, readers)
      : productionSources(readers);
  for (const sha of firstParent) {
    const runs = sourceRuns(sha);
    requireEvidence(runs.length <= 1, 'ambiguous eligible source runs');
    if (runs.length === 1) {
      const { id, run_attempt: attempt } = runs[0];
      return [{ sha, sourceRunId: String(id), sourceAttempt: String(attempt) }];
    }
  }
  return [];
}
