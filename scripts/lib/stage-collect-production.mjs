import { execFileSync } from 'node:child_process';
import { downloadJsonArtifact } from '../../.github/scripts/production-marker-state.mjs';
import { observeProductionAttempt } from '../../.github/scripts/production-release-observation.mjs';

const RELEASE_RUN_CAP = 160;
export function readReleaseFirstParent() {
  return execFileSync('git', ['rev-list', '--first-parent', 'origin/main'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
    .trim()
    .split('\n');
}

export function collectProductionReceipts({
  gh,
  repository,
  runs,
  readArtifact = (...args) => downloadJsonArtifact(...args, true),
}) {
  const reads = route =>
    JSON.parse(gh(['api', `repos/${repository}/${route}`]));
  const attempts = [];
  const unknownRuns = new Set();
  const candidates = runs
    .filter(
      run =>
        !run.jobs?.length ||
        run.attempt !== 1 ||
        run.jobs.some(
          job =>
            (job.name === 'Production Verified' ||
              job.name === 'Production Release / Promote to Production') &&
            ['SUCCESS', 'FAILURE', 'CANCELLED', 'TIMED_OUT'].includes(
              job.conclusion
            )
        )
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const run of candidates.slice(RELEASE_RUN_CAP)) unknownRuns.add(run.id);
  for (const run of candidates.slice(0, RELEASE_RUN_CAP)) {
    try {
      if (![1, 2].includes(run.attempt) || run.headSha !== run.workflowHeadSha)
        throw new Error('Unbound run identity');
      const artifacts = reads(`actions/runs/${run.id}/artifacts?per_page=100`);
      if (
        !Array.isArray(artifacts?.artifacts) ||
        artifacts.total_count !== artifacts.artifacts.length
      )
        throw new Error('Incomplete artifact listing');
      const load = (matches, file, companions) => {
        if (matches.length === 0) return null;
        const [artifact] = matches;
        if (
          matches.length !== 1 ||
          artifact.expired ||
          !Number.isSafeInteger(artifact.id)
        )
          throw new Error('Ambiguous, expired or invalid artifact');
        return {
          artifact,
          payload: readArtifact(repository, artifact.id, file, companions),
        };
      };
      const markers = artifacts.artifacts.filter(artifact =>
        [
          `production-generation-verified-${run.headSha}`,
          `production-generation-verified-recovery-${run.headSha}`,
        ].includes(artifact.name)
      );
      let markerAttempts = [];
      let markersUnknown = false;
      try {
        markerAttempts = markers.map(artifact =>
          load([artifact], 'production-generation-verified.json', [
            'release-risk-receipt.json',
          ])
        );
      } catch {
        markersUnknown = true;
        unknownRuns.add(run.id);
      }
      for (let attempt = 1; attempt <= run.attempt; attempt += 1) {
        const result = reads(
          `actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`
        );
        if (
          !Array.isArray(result?.jobs) ||
          result.total_count !== result.jobs.length ||
          result.jobs.length === 0
        )
          throw new Error('Incomplete attempt jobs');
        const provenance = load(
          artifacts.artifacts.filter(
            artifact =>
              artifact.name ===
              `production-input-provenance-${run.headSha}-${attempt}`
          ),
          'deployment.json',
          ['artifact.json', 'inputs.json', 'sbom.cdx.json']
        );
        const exact = markerAttempts.filter(
          marker => Number(marker.payload?.controllerAttempt) === attempt
        );
        const ambiguous =
          markersUnknown ||
          exact.length > 1 ||
          markerAttempts.some(
            marker =>
              ![1, 2].includes(Number(marker.payload?.controllerAttempt)) ||
              Number(marker.payload.controllerAttempt) > run.attempt
          );
        const observation = observeProductionAttempt({
          repository,
          run,
          attempt,
          jobs: result.jobs,
          provenance,
          marker: ambiguous ? null : exact[0],
        });
        if (ambiguous) observation.state = 'unknown';
        if (observation.state === 'unknown') unknownRuns.add(run.id);
        attempts.push(observation);
      }
    } catch {
      unknownRuns.add(run.id);
    }
  }
  return { attempts, unknownRuns: [...unknownRuns] };
}
export function collectReleaseEvidence({
  gh,
  repository,
  controllers,
  sources,
  prs,
  prFailures,
  runFailures,
}) {
  sources['github-pr-merge-coverage'] = {
    ok:
      sources['github-pr'].ok &&
      !prFailures.some(
        note => !/^pr #\d+ (?:timeline|commits) truncated$/.test(note)
      ),
    n: prs.length,
  };
  const evidence = collectProductionReceipts({
    gh,
    repository,
    runs: [...controllers.production, ...controllers.productionUnsuccessful],
  });
  sources['github-production-receipts'] = {
    ok:
      sources['github-controller'].ok &&
      !evidence.unknownRuns.length &&
      !runFailures.some(note => note.includes('production-controller.yml')),
    n: evidence.attempts.length,
    unknownRuns: evidence.unknownRuns.slice(0, 10),
  };
  let firstParent = null;
  try {
    firstParent = readReleaseFirstParent();
  } catch {}
  sources['git-main-first-parent'] = {
    ok: !!firstParent,
    n: firstParent?.length ?? 0,
  };
  return { ...evidence, repository, firstParent };
}
