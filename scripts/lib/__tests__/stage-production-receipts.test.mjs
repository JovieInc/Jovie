import { describe, expect, it } from 'vitest';
import { observeProductionAttempt } from '../../../.github/scripts/production-release-observation.mjs';
import { collectProductionReceipts } from '../stage-collect-production.mjs';
import { deriveReleaseClocks, releaseGenerations } from '../stage-derive.mjs';

const releaseSources = {
  'github-production-receipts': { ok: true },
  'github-pr-merge-coverage': { ok: true },
};

describe('production attempt receipts', () => {
  const repository = 'JovieInc/Jovie';
  const sha = '372565683fabf5172919267c043b8ba4dfb90e88';
  const runId = 48395265899;
  const deploymentId = 'dpl_GL8yLeMdnyAPGWaaaBYDE8Lsrp5o';
  const promotedAt = '2026-12-09T21:02:32Z';
  const key = { head_sha: sha, head_branch: 'main' };
  const names = [
    'Production Release / Promote to Production',
    'Production Verified',
  ];
  const provenanceName = `production-input-provenance-${sha}-1`;
  const markerName = `production-generation-verified-${sha}`;
  const run = JSON.parse(
    `{"id":${runId},"attempt":1,"repositoryId":1030964787,"workflowPath":".github/workflows/production-controller.yml","headRepository":"${repository}","headBranch":"main","event":"workflow_run","headSha":"${sha}","workflowHeadSha":"${sha}","createdAt":"2026-12-09T20:14:06Z","jobs":[{"name":"${names[0]}","conclusion":"SUCCESS"}]}`
  );
  const artifact = (id, name, created_at) => ({
    id,
    name,
    created_at,
    expired: false,
    workflow_run: {
      ...key,
      id: runId,
      repository_id: run.repositoryId,
      head_repository_id: run.repositoryId,
    },
  });
  const deployment = {
    id: deploymentId,
    target: 'production',
    readyState: 'READY',
  };
  const provenance = {
    artifact: artifact(1, provenanceName, '2026-12-09T20:54:09Z'),
    payload: {
      schema: 'jovie.production-inputs/v1',
      phase: 'deployment-bound',
      sourceSha: sha,
      deployment,
    },
  };
  const attemptJob = (id, name, conclusion, steps = []) => ({
    ...key,
    id,
    name,
    status: 'completed',
    conclusion,
    steps,
    run_id: runId,
    run_attempt: 1,
  });
  const step = (name, conclusion) => ({
    name,
    conclusion,
    completed_at: promotedAt,
  });
  const upload = 'Preserve exact verified-generation marker';
  const promote = attemptJob(2, names[0], 'success', [
    step('Promote staged production deployment', 'success'),
  ]);
  const jobs = [
    promote,
    attemptJob(3, names[1], 'failure', [step(upload, 'skipped')]),
  ];
  const greenJobs = [
    promote,
    attemptJob(3, names[1], 'success', [step(upload, 'success')]),
  ];
  const runEvidence = { repository, run, attempt: 1, jobs, provenance };
  const marker = {
    artifact: artifact(4, markerName, '2026-12-09T21:19:25Z'),
    payload: {
      sha,
      deploymentId,
      controllerRun: String(runId),
      controllerAttempt: '1',
    },
  };
  const verified = observeProductionAttempt({
    ...runEvidence,
    jobs: greenJobs,
    marker,
  });

  it('replays the 21:02 promotion with failed smoke; a healthy same-SHA CLI alias is not verification', () => {
    const gh = args => {
      if (args[1].endsWith('/artifacts?per_page=100'))
        return JSON.stringify({
          total_count: 1,
          artifacts: [provenance.artifact],
        });
      expect(args[1]).toContain(`/runs/${runId}/attempts/1/jobs?`);
      return JSON.stringify({ total_count: jobs.length, jobs });
    };
    const evidence = collectProductionReceipts({
      gh,
      repository,
      runs: [run],
      readArtifact: (_repo, id) => {
        expect(id).toBe(1);
        return provenance.payload;
      },
    });
    const result = deriveReleaseClocks(
      {
        prs: [
          { repository, mergeCommitSha: sha, mergedAt: '2026-12-09T19:04:25Z' },
        ],
        sources: releaseSources,
        releaseReceipts: {
          ...evidence,
          firstParent: [sha],
          repository,
          observedAlias: {
            sha,
            deploymentId: 'dpl_cli_after_rotation',
            health: 'healthy',
          },
        },
      },
      Date.parse('2026-12-09T21:20:00Z')
    );
    expect(result.clocks).toMatchObject({
      state: 'observed',
      promotedAt,
      verifiedAt: null,
      oldestUnverifiedEligibleAgeSeconds: 8135,
      unverifiedEligibleCount: 1,
    });
    const wrongDeployment = observeProductionAttempt({
      ...runEvidence,
      jobs: greenJobs,
      marker: {
        ...marker,
        payload: { ...marker.payload, deploymentId: 'dpl_cli_after_rotation' },
      },
    });
    expect(wrongDeployment).toMatchObject({
      state: 'unknown',
      verification: null,
    });
  });

  it('rejects historical job-only false green (46362454526) and unavailable evidence', () => {
    const skipped = step => ({ ...step, conclusion: 'skipped' });
    const falseGreen = observeProductionAttempt({
      ...runEvidence,
      jobs: greenJobs.map(row => ({
        ...row,
        steps: row.steps.map(skipped),
      })),
    });
    expect(falseGreen).toEqual({
      state: 'not-promoted',
      promotion: null,
      verification: null,
    });
    const unknown = collectProductionReceipts({
      gh: () => {
        throw new Error('403');
      },
      repository,
      runs: [run],
    });
    expect(unknown).toEqual({ attempts: [], unknownRuns: [runId] });
  });

  it('covers an older first-parent merge, not newer or unrelated merges', () => {
    const result = deriveReleaseClocks(
      {
        prs: ['older', 'newer', 'unrelated'].map(mergeCommitSha => ({
          repository,
          mergeCommitSha,
          mergedAt: '2026-12-09T19:04:25Z',
        })),
        sources: releaseSources,
        releaseReceipts: {
          repository,
          firstParent: ['newer', sha, 'older'],
          attempts: [verified],
        },
      },
      Date.parse('2026-12-09T21:20:00Z')
    );
    expect(result.covered.get('older').verified).toBe(
      marker.artifact.created_at
    );
    expect(result.covered.get('newer').verified).toBeNull();
    expect(result.covered.get('unrelated').verified).toBeNull();
    expect(result.clocks.oldestUnverifiedEligibleAgeSeconds).toBeNull();
  });

  it('uses exact artifact time, deduplicates repeated receipts, and does not certify a rolled-back attempt', () => {
    expect(verified).toMatchObject({
      state: 'verified',
      verification: {
        at: marker.artifact.created_at,
        deploymentId,
        runId,
        attempt: 1,
      },
    });
    expect(
      releaseGenerations({
        repository,
        firstParent: [sha],
        attempts: [verified, verified],
      })
    ).toHaveLength(1);
    expect(
      observeProductionAttempt({
        ...runEvidence,
        marker,
        jobs: [
          ...greenJobs,
          attemptJob(
            4,
            'Production Release / Centralized production rollback',
            'success'
          ),
        ],
      })
    ).toMatchObject({ state: 'unknown', verification: null });
  });

  it.each([
    ['repository', { headRepository: 'other/repo' }, {}],
    ['SHA', {}, { sha: 'c'.repeat(40) }],
    ['attempt', {}, { controllerAttempt: '2' }],
    ['run', {}, { controllerRun: '112' }],
  ])('rejects a mismatched %s', (_field, runOverride, payloadOverride) => {
    const result = observeProductionAttempt({
      ...runEvidence,
      jobs: greenJobs,
      run: { ...run, ...runOverride },
      marker: { ...marker, payload: { ...marker.payload, ...payloadOverride } },
    });
    expect(result).toMatchObject({ state: 'unknown', verification: null });
  });
});
