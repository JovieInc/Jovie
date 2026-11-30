import { execFileSync } from 'node:child_process';
import {
  collectProductionGitRange,
  planProductionLaneRange,
  resolveExactGreenEvidence,
  resolveHistoricalLaneEvidence,
  resolveRangeWebEvidence,
} from '../../scripts/lib/production-lane-range.mjs';

function readCanonicalProductionIdentity() {
  try {
    return JSON.parse(
      execFileSync(
        'curl',
        [
          '--fail',
          '--silent',
          '--connect-timeout',
          '5',
          '--max-time',
          '15',
          '--retry',
          '2',
          '--retry-all-errors',
          'https://jov.ie/api/health/build-info',
        ],
        {
          encoding: 'utf8',
          timeout: 55_000,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      )
    );
  } catch {
    throw new Error('canonical production identity is unavailable');
  }
}

// An otherwise non-Web candidate can carry unstaged Web changes or still
// require a new Web bind in production. Stage its exact SHA in either case
// so the production certificate can find a same-build isolated Preview.
// Web evidence resolves exactly as production does: the exact anchor first,
// then a later green tip only when the anchor has no passing receipt at all.
export function resolveStagingCarryover({
  repository,
  expectedSha,
  sourceCiRunId,
  currentReceipt,
  identity,
  readProductionIdentity = readCanonicalProductionIdentity,
  collectRange = collectProductionGitRange,
  resolveEvidence = resolveHistoricalLaneEvidence,
  resolveGreen = resolveExactGreenEvidence,
}) {
  if (
    repository !== 'JovieInc/Jovie' ||
    !/^[a-f0-9]{40}$/.test(expectedSha) ||
    !/^[1-9][0-9]*$/.test(sourceCiRunId) ||
    currentReceipt?.provenance?.sha !== expectedSha ||
    currentReceipt?.releaseRouting?.sourceMainRunId !== sourceCiRunId ||
    currentReceipt?.aggregatePassed !== true ||
    !Array.isArray(currentReceipt?.selectedLanes) ||
    currentReceipt.selectedLanes.some(lane => typeof lane !== 'string') ||
    currentReceipt.selectedLanes.includes('web')
  )
    throw new Error(
      'staging carryover requires exact successful non-Web main CI evidence'
    );
  if (
    !/^[a-f0-9]{40}$/.test(identity?.commitSha) ||
    !/^dpl_[A-Za-z0-9]+$/.test(identity?.deploymentId) ||
    identity?.environment !== 'preview'
  )
    throw new Error('canonical staging identity is malformed');
  const base = {
    stagingSha: identity.commitSha,
    deploymentId: identity.deploymentId,
  };
  if (identity.commitSha === expectedSha)
    return { ...base, outcome: 'not_applicable' };

  const planFrom = deployedSha => {
    const range = collectRange(deployedSha, expectedSha);
    const plan = planProductionLaneRange({
      deployedSha,
      currentSha: expectedSha,
      ...range,
    });
    return { range, plan };
  };
  let { range, plan } = planFrom(identity.commitSha);
  if (!plan.webEvidenceSha) {
    const live = readProductionIdentity();
    if (
      !/^[a-f0-9]{40}$/.test(live?.commitSha) ||
      !/^dpl_[A-Za-z0-9]+$/.test(live?.deploymentId) ||
      live?.environment !== 'production'
    )
      throw new Error('canonical production identity is malformed');
    if (live.commitSha !== identity.commitSha) {
      ({ range, plan } = planFrom(live.commitSha));
    }
    if (!plan.runWeb) return { ...base, outcome: 'not_applicable' };
    // A live bind with no Web changes still runs the exact staging build and
    // canary. There is no historical Web admission to attach to its receipt.
    if (!plan.webEvidenceSha)
      return { ...base, outcome: 'proceed', webBindReason: plan.webBindReason };
  }
  const anchorIndex = range.commitsNewestFirst.findIndex(
    commit => commit.sha === plan.webEvidenceSha
  );
  const { webEvidence } = resolveRangeWebEvidence({
    repository,
    anchorSha: plan.webEvidenceSha,
    currentSha: expectedSha,
    laterTipShas: range.commitsNewestFirst
      .slice(0, Math.max(anchorIndex, 0))
      .map(commit => commit.sha),
    resolveExactImpl: ({ sha, lane }) =>
      resolveEvidence({ repository, sha, lane }),
    resolveGreenImpl: ({ sha }) => resolveGreen({ repository, sha }),
  });
  return { ...base, outcome: 'proceed', webEvidence };
}
