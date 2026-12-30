#!/usr/bin/env node
// When a staging generation finishes as superseded, Production Controller
// used to skip promotion entirely while production aged on main. If production
// is stale, rebind to the newest terminal deployed staging generation on
// main's lineage that production still lacks (anti-starvation, JOV-7149 family).
import {
  PRODUCTION_BUILD_INFO_URL,
  productionStaleness,
} from './staging-supersession-policy.mjs';

const SHA = /^[0-9a-f]{40}$/;
const ID = /^[1-9][0-9]*$/;
const STAGING_PATH = '.github/workflows/staging-controller.yml';
const STAGING_RUNS_LIMIT = 40;

function compareStatus(api, repository, base, head) {
  try {
    return api(`repos/${repository}/compare/${base}...${head}`)?.status ?? '';
  } catch {
    return '';
  }
}

function onMainLineage(api, repository, candidateSha, currentMainSha) {
  // lineage-semantic: exact-generation
  if (candidateSha === currentMainSha) return true;
  const status = compareStatus(api, repository, candidateSha, currentMainSha);
  return status === 'ahead' || status === 'identical';
}

function aheadOfLive(api, repository, liveSha, candidateSha) {
  if (!SHA.test(liveSha ?? '')) return true;
  if (candidateSha === liveSha) return false;
  const status = compareStatus(api, repository, liveSha, candidateSha);
  return status === 'ahead';
}

function readCompletionForRun({ repository, run, api, readArtifact }) {
  if (
    run?.status !== 'completed' ||
    run.conclusion !== 'success' ||
    run.path !== STAGING_PATH ||
    run.event !== 'workflow_run' ||
    run.head_branch !== 'main' ||
    !ID.test(String(run.id)) ||
    !ID.test(String(run.run_attempt))
  ) {
    return null;
  }
  const listing = api(
    `repos/${repository}/actions/runs/${run.id}/artifacts?per_page=100`
  );
  const artifacts = (listing?.artifacts ?? []).filter(
    a =>
      a?.name === `staging-completion-${run.run_attempt}` &&
      a.expired === false &&
      a.workflow_run?.id === run.id
  );
  if (artifacts.length !== 1 || !ID.test(String(artifacts[0].id))) return null;
  const completion = readArtifact(artifacts[0].id, 'staging-completion.json');
  if (
    completion?.schema !== 'jovie-staging-completion/v1' ||
    completion.terminal !== true ||
    completion.repository !== repository ||
    completion.outcome !== 'deployed' ||
    !SHA.test(completion.sha) ||
    completion.controllerRunId !== String(run.id) ||
    completion.controllerRunAttempt !== String(run.run_attempt)
  ) {
    return null;
  }
  return { completion, artifactId: artifacts[0].id };
}

/**
 * @returns {null | { run, completion }}
 */
export function findNewestDeployedStagingOnMainLineage({
  repository,
  currentMainSha,
  liveSha,
  api,
  readArtifact,
}) {
  if (!SHA.test(currentMainSha ?? '')) return null;
  const listing = api(
    `repos/${repository}/actions/workflows/staging-controller.yml/runs?branch=main&event=workflow_run&status=completed&per_page=${STAGING_RUNS_LIMIT}`
  );
  const runs = Array.isArray(listing?.workflow_runs)
    ? [...listing.workflow_runs].sort((a, b) => b.id - a.id)
    : [];
  let best = null;
  for (const run of runs) {
    const row = readCompletionForRun({ repository, run, api, readArtifact });
    if (!row) continue;
    const { completion } = row;
    if (!onMainLineage(api, repository, completion.sha, currentMainSha))
      continue;
    if (!aheadOfLive(api, repository, liveSha, completion.sha)) continue;
    // lineage-semantic: exact-generation
    const distanceToMain =
      completion.sha === currentMainSha
        ? 0
        : compareStatus(api, repository, completion.sha, currentMainSha) ===
            'ahead'
          ? 1
          : 9;
    const rank = { distanceToMain, runId: run.id, sha: completion.sha };
    if (
      !best ||
      rank.distanceToMain < best.rank.distanceToMain ||
      (rank.distanceToMain === best.rank.distanceToMain &&
        rank.runId > best.rank.runId)
    ) {
      best = { run, completion, rank };
    }
  }
  return best ? { run: best.run, completion: best.completion } : null;
}

/**
 * Rebind a superseded staging completion to a promotable deployed generation
 * when production is stale. Returns null when catch-up does not apply.
 */
export function resolveSupersededCatchUp({
  repository,
  completion,
  api,
  readArtifact,
  fetchJson,
  bindReleaseSource,
  nowMs = Date.now(),
}) {
  if (completion?.outcome !== 'superseded') return null;
  let currentMainSha;
  try {
    currentMainSha = api(`repos/${repository}/git/ref/heads/main`)?.object?.sha;
  } catch {
    return null;
  }
  if (!SHA.test(currentMainSha ?? '')) return null;

  const liveSha = (() => {
    try {
      return fetchJson(PRODUCTION_BUILD_INFO_URL)?.commitSha;
    } catch {
      return undefined;
    }
  })();
  const compare = SHA.test(liveSha ?? '')
    ? api(`repos/${repository}/compare/${liveSha}...${currentMainSha}`)
    : undefined;
  const staleness = productionStaleness({ liveSha, compare, nowMs });
  if (!staleness.stale) return null;

  const deployed = findNewestDeployedStagingOnMainLineage({
    repository,
    currentMainSha,
    liveSha,
    api,
    readArtifact,
  });
  if (!deployed) return null;

  const catchTrigger = api(
    `repos/${repository}/actions/runs/${deployed.run.id}/attempts/${deployed.run.run_attempt}`
  );
  const rebound = bindReleaseSource({
    repository,
    trigger: catchTrigger,
    api,
    readArtifact,
  });
  if (!rebound.eligible || rebound.outcome !== 'deployed') return null;
  return {
    ...rebound,
    eligible: true,
    catchUp: {
      fromSha: completion.sha,
      toSha: rebound.sha,
      reason: staleness.reason,
      stagingRunId: deployed.run.id,
    },
  };
}
