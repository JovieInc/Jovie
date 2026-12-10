import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveHistoricalLaneEvidence } from '../production-lane-range.mjs';

/** A CI run's aggregate conclusion is its worst job, advisory ones included. */
const sha = character => character.repeat(40);
const repository = 'JovieInc/Jovie';

function receipt({ headSha, runId = 101, runAttempt = 1 }) {
  return {
    provenance: {
      sha: headSha,
      runId: String(runId),
      runAttempt: String(runAttempt),
    },
    selectedLanes: ['web', 'operations'],
    aggregatePassed: true,
    admissions: {
      web: { selected: true, passed: true, results: ['success', 'success'] },
    },
  };
}

function fixtureRun({ event, headSha, conclusion }) {
  return {
    id: 101,
    run_attempt: 1,
    event,
    head_sha: headSha,
    head_branch: event === 'push' ? 'main' : 'gh-readonly-queue/main/pr-1-base',
    path: '.github/workflows/ci.yml',
    head_repository: { full_name: repository },
    status: 'completed',
    conclusion,
  };
}

function gateJob(run) {
  return {
    id: run.id + 300,
    name: run.event === 'push' ? 'Main Release Ready' : 'PR Ready',
    run_id: run.id,
    run_attempt: run.run_attempt,
    head_sha: run.head_sha,
    status: 'completed',
    conclusion: 'success',
  };
}

function advisoryJob(run) {
  return {
    id: run.id + 301,
    name: 'Storybook Surface Matrix (combined) (1)',
    run_id: run.id,
    run_attempt: run.run_attempt,
    head_sha: run.head_sha,
    status: 'completed',
    conclusion: 'failure',
  };
}

function ghJson({ runs, jobs, artifactSha, runAttempt = 1 }) {
  return endpoint => {
    if (endpoint.includes('/ci.yml/runs?')) {
      const event = new URL(endpoint, 'https://api.invalid').searchParams.get(
        'event'
      );
      return { workflow_runs: runs.filter(run => run.event === event) };
    }
    if (endpoint.includes('/jobs?')) return { total_count: jobs.length, jobs };
    if (endpoint.includes('/artifacts?')) {
      return {
        total_count: 1,
        artifacts: [
          {
            id: 202,
            name: `product-lane-final-${artifactSha}-${runAttempt}`,
            expired: false,
          },
        ],
      };
    }
    throw new Error(`Unexpected fixture endpoint: ${endpoint}`);
  };
}

function resolve({ runs, jobs, artifactSha }) {
  return resolveHistoricalLaneEvidence({
    repository,
    sha: artifactSha,
    lane: 'web',
    ghJsonImpl: ghJson({ runs, jobs, artifactSha }),
    downloadFinalReceiptImpl: () => receipt({ headSha: artifactSha }),
  });
}

describe('production lane range advisory admission', () => {
  // 2026-12-10: 5f45b8ce's only CI run had a green `PR Ready` gate and a valid
  // sealed receipt, but the advisory Storybook Surface Matrix reddened the run,
  // so release authorization rejected every lane and stalled the controller.
  it('accepts a merge-group run an advisory job reddened when the gate passed', () => {
    const evidenceSha = sha('b');
    const run = fixtureRun({
      event: 'merge_group',
      headSha: evidenceSha,
      conclusion: 'failure',
    });

    expect(
      resolve({
        runs: [run],
        jobs: [gateJob(run), advisoryJob(run)],
        artifactSha: evidenceSha,
      })
    ).toMatchObject({
      sha: evidenceSha,
      lane: 'web',
      event: 'merge_group',
      runId: 101,
      runAttempt: 1,
      artifactId: 202,
    });
  });

  it('still rejects a merge-group run whose gate job did not pass', () => {
    const evidenceSha = sha('b');
    const run = fixtureRun({
      event: 'merge_group',
      headSha: evidenceSha,
      conclusion: 'failure',
    });
    const failedGate = { ...gateJob(run), conclusion: 'failure' };

    expect(() =>
      resolve({
        runs: [run],
        jobs: [failedGate],
        artifactSha: evidenceSha,
      })
    ).toThrow(
      `expected one exact passing web receipt for ${evidenceSha}; found 0`
    );
  });

  it('still rejects a merge-group run without a sealed receipt', () => {
    const evidenceSha = sha('b');
    const run = fixtureRun({
      event: 'merge_group',
      headSha: evidenceSha,
      conclusion: 'failure',
    });
    const ghJsonImpl = ghJson({
      runs: [run],
      jobs: [gateJob(run)],
      artifactSha: evidenceSha,
    });

    expect(() =>
      resolveHistoricalLaneEvidence({
        repository,
        sha: evidenceSha,
        lane: 'web',
        ghJsonImpl: endpoint =>
          endpoint.includes('/artifacts?')
            ? { total_count: 0, artifacts: [] }
            : ghJsonImpl(endpoint),
        downloadFinalReceiptImpl: () => receipt({ headSha: evidenceSha }),
      })
    ).toThrow(
      `expected one exact passing web receipt for ${evidenceSha}; found 0`
    );
  });

  it('still requires a fully green main-push run', () => {
    const evidenceSha = sha('c');
    const run = fixtureRun({
      event: 'push',
      headSha: evidenceSha,
      conclusion: 'failure',
    });

    expect(() =>
      resolve({
        runs: [run],
        jobs: [gateJob(run), advisoryJob(run)],
        artifactSha: evidenceSha,
      })
    ).toThrow(
      `expected one exact passing web receipt for ${evidenceSha}; found 0`
    );
  });
});

describe('production lane range conclusion policy', () => {
  // The behaviour above is the policy; this pins the intent so the guard
  // cannot quietly regain an aggregate-conclusion requirement for merge groups.
  // An advisory queue job reddening a merge-group run must never veto release:
  // the sealed receipt and the named gate job prove the lanes exactly, and
  // production-drift.test.mjs enforces the controller side of the same policy.
  const source = readFileSync(
    new URL('../production-lane-range.mjs', import.meta.url),
    'utf8'
  );

  it('admits merge-group runs on completion and gates only push runs on green', () => {
    expect(source).toContain("runRecord.status === 'completed' &&");
    expect(source).toContain(
      "(event !== 'push' || runRecord.conclusion === 'success') &&"
    );
  });

  it('keeps no bare aggregate-conclusion requirement on the run', () => {
    expect(source).not.toMatch(/runRecord\.conclusion === 'success' &&/);
  });
});
