import assert from 'node:assert/strict';

export const repository = 'JovieInc/Jovie';
export const sha = 'd79674db0f3ce591ca06dbe3162e7e574fb1d299';
export const stageId = 36765368027;
export const ciId = 36765305437;

export function fixture() {
  const trigger = {
    id: stageId,
    run_attempt: 1,
    workflow_id: 31,
    head_sha: sha,
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    repository: { id: 1030964787, full_name: repository },
    head_repository: { id: 1030964787, full_name: repository },
  };
  const ci = {
    ...trigger,
    id: ciId,
    workflow_id: 30,
    run_attempt: 2,
    path: '.github/workflows/ci.yml',
    event: 'push',
  };
  const completion = {
    schema: 'jovie-staging-completion/v1',
    terminal: true,
    repository,
    sha,
    outcome: 'deployed',
    sourceCiRunId: String(ciId),
    sourceCiRunAttempt: '2',
    controllerRunId: String(stageId),
    controllerRunAttempt: '1',
  };
  const deployment = {
    ...completion,
    schema: 'jovie-staging-deployment/v1',
    state: 'superseded_after_mutation',
    deploymentId: 'dpl_exactStage',
    alias: 'staging.jov.ie',
    environment: 'preview',
    exactIdentity: 'passed',
    routeSmoke: 'passed',
    privacy: 'robots-block-all-and-http-noindex',
  };
  const artifacts = ['staging-completion-1', `staging-deployment-${sha}`].map(
    (name, index) => ({
      id: index + 101,
      name,
      expired: false,
      workflow_run: {
        id: stageId,
        repository_id: 1030964787,
        head_repository_id: 1030964787,
      },
    })
  );
  const routes = {
    [`repos/${repository}/actions/workflows/staging-controller.yml`]: {
      id: 31,
      name: 'Staging Controller',
      path: trigger.path,
      state: 'active',
    },
    [`repos/${repository}/actions/runs/${stageId}/attempts/1`]:
      structuredClone(trigger),
    [`repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`]: {
      total_count: 2,
      artifacts,
    },
    [`repos/${repository}/actions/runs/${ciId}/attempts/2`]: ci,
  };
  const producerJobs = {
    total_count: 1,
    jobs: [
      {
        id: 700,
        run_id: stageId,
        run_attempt: 1,
        head_sha: sha,
        head_branch: 'main',
        name: 'staging-release / Preserve exact staging deployment receipt',
        status: 'completed',
        conclusion: 'success',
      },
    ],
  };
  routes[
    `repos/${repository}/actions/runs/${stageId}/attempts/1/jobs?per_page=100`
  ] = producerJobs;
  const reads = [];
  const input = {
    repository,
    trigger,
    api: route => {
      reads.push(route);
      assert.ok(route in routes, `unexpected API ${route}`);
      return routes[route];
    },
    readArtifact: (id, name) => {
      assert.equal(
        name,
        id === 101
          ? 'staging-completion.json'
          : 'staging-deployment-receipt.json'
      );
      return id === 101 ? completion : deployment;
    },
  };
  return {
    input,
    routes,
    trigger,
    ci,
    completion,
    deployment,
    artifacts,
    reads,
    producerJobs,
  };
}
