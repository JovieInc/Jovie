import {
  collectProductionGitRange,
  planProductionLaneRange,
  resolveExactGreenEvidence,
  resolveHistoricalLaneEvidence,
  resolveRangeWebEvidence,
} from '../../scripts/lib/production-lane-range.mjs';

// A coalesced main push can select only Mac/operations although an earlier,
// merge-group-qualified Web change has never reached staging. Keep the sealed
// current CI routing honest; stage the cumulative Web delta at current main.
// Web evidence resolves exactly as production does: the exact anchor first,
// then a later green tip only when the anchor has no passing receipt at all.
export function resolveStagingCarryover({
  repository,
  expectedSha,
  sourceCiRunId,
  currentReceipt,
  identity,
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
  const range = collectRange(identity.commitSha, expectedSha);
  const plan = planProductionLaneRange({
    deployedSha: identity.commitSha,
    currentSha: expectedSha,
    ...range,
  });
  if (!plan.selectedLanes.includes('web'))
    return { ...base, outcome: 'not_applicable' };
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
