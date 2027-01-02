import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findNewestDeployedStagingOnMainLineage,
  resolveSupersededCatchUp,
} from './production-superseded-catchup.mjs';

const repository = 'JovieInc/Jovie';
const live = '1111111111111111111111111111111111111111';
const main = '3333333333333333333333333333333333333333';
const deployedSha = '2222222222222222222222222222222222222222';
const supersededSha = '1000000000000000000000000000000000000001';

test('findNewestDeployedStagingOnMainLineage prefers the deployed generation closest to main', () => {
  const stageRun = {
    id: 9001,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
  };
  const api = route => {
    if (route.includes('workflows/staging-controller.yml/runs'))
      return { workflow_runs: [stageRun] };
    if (route.includes('/compare/')) return { status: 'ahead' };
    if (route.endsWith('/git/ref/heads/main')) return { object: { sha: main } };
    if (route.includes('/artifacts'))
      return {
        artifacts: [
          {
            id: 42,
            name: 'staging-completion-1',
            expired: false,
            workflow_run: { id: 9001 },
          },
        ],
      };
    if (route.includes('/attempts/'))
      return {
        ...stageRun,
        workflow_id: 31,
        repository: { id: 1, full_name: repository },
        head_repository: { id: 1, full_name: repository },
      };
    throw new Error(`unexpected route ${route}`);
  };
  const readArtifact = () => ({
    schema: 'jovie-staging-completion/v1',
    terminal: true,
    repository,
    sha: deployedSha,
    outcome: 'deployed',
    sourceCiRunId: '1',
    sourceCiRunAttempt: '1',
    controllerRunId: '9001',
    controllerRunAttempt: '1',
  });
  const found = findNewestDeployedStagingOnMainLineage({
    repository,
    currentMainSha: main,
    liveSha: live,
    api,
    readArtifact,
  });
  assert.equal(found?.completion.sha, deployedSha);
});

test('resolveSupersededCatchUp rebinding requires stale production and a deployed successor', () => {
  const stageRun = {
    id: 9001,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
    workflow_id: 31,
    repository: { id: 1, full_name: repository },
    head_repository: { id: 1, full_name: repository },
  };
  const rebound = {
    ci: { id: 5 },
    eligible: true,
    outcome: 'deployed',
    sha: deployedSha,
    stagingArtifactId: '99',
  };
  const caught = resolveSupersededCatchUp({
    repository,
    completion: { outcome: 'superseded', sha: supersededSha },
    api: route => {
      if (route.endsWith('/git/ref/heads/main'))
        return { object: { sha: main } };
      if (route.includes('staging-controller.yml/runs'))
        return { workflow_runs: [stageRun] };
      if (route.includes('/artifacts'))
        return {
          artifacts: [
            {
              id: 42,
              name: 'staging-completion-1',
              expired: false,
              workflow_run: { id: 9001 },
            },
          ],
        };
      if (
        route.includes('/attempts/9001/attempts/1') ||
        route.includes('/runs/9001/attempts/1')
      )
        return stageRun;
      if (route.includes('/compare/'))
        return {
          ahead_by: 2,
          status: 'ahead',
          commits: [
            { commit: { committer: { date: '2026-12-29T00:00:00Z' } } },
          ],
        };
      throw new Error(route);
    },
    readArtifact: () => ({
      schema: 'jovie-staging-completion/v1',
      terminal: true,
      repository,
      sha: deployedSha,
      outcome: 'deployed',
      sourceCiRunId: '1',
      sourceCiRunAttempt: '1',
      controllerRunId: '9001',
      controllerRunAttempt: '1',
    }),
    fetchJson: () => ({ commitSha: live }),
    bindReleaseSource: () => rebound,
    nowMs: Date.parse('2026-12-29T05:00:00Z'),
  });
  assert.equal(caught?.sha, deployedSha);
  assert.equal(caught?.catchUp.fromSha, supersededSha);
});

test('resolveSupersededCatchUp no-ops when completion is not superseded', () => {
  assert.equal(
    resolveSupersededCatchUp({
      repository,
      completion: { outcome: 'deployed', sha: deployedSha },
      api: () => {
        throw new Error('api should not run');
      },
      readArtifact: () => ({}),
      fetchJson: () => ({ commitSha: live }),
      bindReleaseSource: () => ({ eligible: true, outcome: 'deployed' }),
    }),
    null
  );
});

test('resolveSupersededCatchUp skips when production already matches main', () => {
  assert.equal(
    resolveSupersededCatchUp({
      repository,
      completion: { outcome: 'superseded', sha: supersededSha },
      api: route => {
        if (route.endsWith('/git/ref/heads/main'))
          return { object: { sha: main } };
        if (route.includes('/compare/')) return { ahead_by: 0, commits: [] };
        throw new Error(route);
      },
      readArtifact: () => ({}),
      fetchJson: () => ({ commitSha: main }),
      bindReleaseSource: () => ({ eligible: true, outcome: 'deployed' }),
      nowMs: Date.parse('2026-12-29T05:00:00Z'),
    }),
    null
  );
});

test('resolveSupersededCatchUp refuses rebound when bind is not promotable', () => {
  const stageRun = {
    id: 9001,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
    workflow_id: 31,
    repository: { id: 1, full_name: repository },
    head_repository: { id: 1, full_name: repository },
  };
  assert.equal(
    resolveSupersededCatchUp({
      repository,
      completion: { outcome: 'superseded', sha: supersededSha },
      api: route => {
        if (route.endsWith('/git/ref/heads/main'))
          return { object: { sha: main } };
        if (route.includes('staging-controller.yml/runs'))
          return { workflow_runs: [stageRun] };
        if (route.includes('/artifacts'))
          return {
            artifacts: [
              {
                id: 42,
                name: 'staging-completion-1',
                expired: false,
                workflow_run: { id: 9001 },
              },
            ],
          };
        if (route.includes('/attempts/')) return stageRun;
        if (route.includes('/compare/'))
          return {
            ahead_by: 2,
            status: 'ahead',
            commits: [
              { commit: { committer: { date: '2026-12-29T00:00:00Z' } } },
            ],
          };
        throw new Error(route);
      },
      readArtifact: () => ({
        schema: 'jovie-staging-completion/v1',
        terminal: true,
        repository,
        sha: deployedSha,
        outcome: 'deployed',
        sourceCiRunId: '1',
        sourceCiRunAttempt: '1',
        controllerRunId: '9001',
        controllerRunAttempt: '1',
      }),
      fetchJson: () => ({ commitSha: live }),
      bindReleaseSource: () => ({ eligible: false, outcome: 'superseded' }),
      nowMs: Date.parse('2026-12-29T05:00:00Z'),
    }),
    null
  );
});

test('findNewestDeployedStagingOnMainLineage picks the newer run at equal distance', () => {
  const olderRun = {
    id: 8000,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
    workflow_id: 31,
    repository: { id: 1, full_name: repository },
    head_repository: { id: 1, full_name: repository },
  };
  const newerRun = { ...olderRun, id: 9002 };
  const olderSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const newerSha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const readArtifact = id => {
    if (id === 41)
      return {
        schema: 'jovie-staging-completion/v1',
        terminal: true,
        repository,
        sha: olderSha,
        outcome: 'deployed',
        sourceCiRunId: '1',
        sourceCiRunAttempt: '1',
        controllerRunId: '8000',
        controllerRunAttempt: '1',
      };
    return {
      schema: 'jovie-staging-completion/v1',
      terminal: true,
      repository,
      sha: newerSha,
      outcome: 'deployed',
      sourceCiRunId: '1',
      sourceCiRunAttempt: '1',
      controllerRunId: '9002',
      controllerRunAttempt: '1',
    };
  };
  const found = findNewestDeployedStagingOnMainLineage({
    repository,
    currentMainSha: main,
    liveSha: live,
    api: route => {
      if (route.includes('staging-controller.yml/runs'))
        return { workflow_runs: [olderRun, newerRun] };
      if (route.includes('/artifacts')) {
        const runId = route.includes('/runs/8000/') ? 8000 : 9002;
        return {
          artifacts: [
            {
              id: runId === 8000 ? 41 : 42,
              name: 'staging-completion-1',
              expired: false,
              workflow_run: { id: runId },
            },
          ],
        };
      }
      if (route.includes('/compare/')) return { status: 'ahead' };
      if (route.endsWith('/git/ref/heads/main'))
        return { object: { sha: main } };
      throw new Error(route);
    },
    readArtifact,
  });
  assert.equal(found?.completion.sha, newerSha);
});

test('resolveSupersededCatchUp returns null when main lookup fails', () => {
  assert.equal(
    resolveSupersededCatchUp({
      repository,
      completion: { outcome: 'superseded', sha: supersededSha },
      api: () => {
        throw new Error('quota');
      },
      readArtifact: () => ({}),
      fetchJson: () => ({ commitSha: live }),
      bindReleaseSource: () => ({}),
    }),
    null
  );
});

test('resolveSupersededCatchUp returns null when build-info is missing', () => {
  assert.equal(
    resolveSupersededCatchUp({
      repository,
      completion: { outcome: 'superseded', sha: supersededSha },
      api: route => {
        if (route.endsWith('/git/ref/heads/main'))
          return { object: { sha: main } };
        if (route.includes('staging-controller.yml/runs'))
          return { workflow_runs: [] };
        throw new Error(route);
      },
      readArtifact: () => ({}),
      fetchJson: () => {
        throw new Error('down');
      },
      bindReleaseSource: () => ({}),
      nowMs: Date.parse('2026-12-29T05:00:00Z'),
    }),
    null
  );
});

test('findNewestDeployedStagingOnMainLineage skips candidates not on main lineage', () => {
  const stageRun = {
    id: 9001,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
  };
  const offMainSha = 'cccccccccccccccccccccccccccccccccccccccc';
  const found = findNewestDeployedStagingOnMainLineage({
    repository,
    currentMainSha: main,
    liveSha: live,
    api: route => {
      if (route.includes('staging-controller.yml/runs'))
        return { workflow_runs: [stageRun] };
      if (route.includes('/artifacts'))
        return {
          artifacts: [
            {
              id: 42,
              name: 'staging-completion-1',
              expired: false,
              workflow_run: { id: 9001 },
            },
          ],
        };
      if (route.includes(`/compare/${offMainSha}`))
        return { status: 'diverged' };
      if (route.includes('/compare/')) return { status: 'ahead' };
      throw new Error(route);
    },
    readArtifact: () => ({
      schema: 'jovie-staging-completion/v1',
      terminal: true,
      repository,
      sha: offMainSha,
      outcome: 'deployed',
      sourceCiRunId: '1',
      sourceCiRunAttempt: '1',
      controllerRunId: '9001',
      controllerRunAttempt: '1',
    }),
  });
  assert.equal(found, null);
});

test('findNewestDeployedStagingOnMainLineage ignores broken staging runs', () => {
  const found = findNewestDeployedStagingOnMainLineage({
    repository,
    currentMainSha: main,
    liveSha: live,
    api: route => {
      if (route.includes('staging-controller.yml/runs'))
        return {
          workflow_runs: [
            {
              id: 1,
              run_attempt: 1,
              status: 'completed',
              conclusion: 'failure',
              path: '.github/workflows/staging-controller.yml',
              event: 'workflow_run',
              head_branch: 'main',
            },
          ],
        };
      if (route.endsWith('/git/ref/heads/main'))
        return { object: { sha: main } };
      throw new Error(route);
    },
    readArtifact: () => ({}),
  });
  assert.equal(found, null);
});
