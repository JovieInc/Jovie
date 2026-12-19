import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverCandidates } from './release-train-evidence.mjs';

const repository = 'JovieInc/Jovie';
const prefix = `repos/${repository}/actions`;
const repo = { id: 1030964787, full_name: repository };
const head = 'a'.repeat(40);
const older = 'b'.repeat(40);
const unrelated = 'c'.repeat(40);
const ciRuns = `${prefix}/workflows/ci.yml/runs?branch=main&event=push`;
const stagingRuns = `${prefix}/workflows/staging-controller.yml/runs?branch=main&event=workflow_run&status=success&per_page=100`;
const exactCi = (sha, success = true) =>
  `${ciRuns}${success ? '&status=success' : ''}&head_sha=${sha}&per_page=100`;
const attemptRoute = run =>
  `${prefix}/runs/${run.id}/attempts/${run.run_attempt}`;
const artifactsRoute = run => `${prefix}/runs/${run.id}/artifacts?per_page=100`;
const listing = (key, rows, total_count = rows.length) => ({
  total_count,
  [key]: rows,
});

function setup(lane, firstParent = [head, older]) {
  const routes = new Map();
  const files = new Map();
  const apiCalls = [];
  const artifactCalls = [];
  const input = {
    repository,
    lane,
    firstParent,
    api(route) {
      apiCalls.push(route);
      assert.ok(routes.has(route), `unexpected GET ${route}`);
      return routes.get(route);
    },
    readArtifact(id, name) {
      const path = `${id}/${name}`;
      artifactCalls.push(path);
      assert.ok(files.has(path), `unexpected artifact ${path}`);
      return files.get(path);
    },
  };
  return { routes, files, apiCalls, artifactCalls, input };
}

function ciRun(id, sha) {
  return {
    id,
    run_attempt: 2,
    workflow_id: 101,
    head_sha: sha,
    path: '.github/workflows/ci.yml',
    event: 'push',
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    repository: repo,
    head_repository: repo,
    created_at: '2026-12-09T21:00:00Z',
  };
}

function artifactFor(run, id, name) {
  return {
    id,
    name,
    expired: false,
    workflow_run: {
      id: run.id,
      repository_id: repo.id,
      head_repository_id: repo.id,
      head_sha: run.head_sha,
      head_branch: 'main',
    },
  };
}

function sealCi(f, run, id) {
  const artifact = artifactFor(
    run,
    id,
    `product-lane-release-${run.head_sha}-${run.run_attempt}`
  );
  const receipt = {
    provenance: { sha: run.head_sha },
    releaseRouting: { sourceMainRunId: String(run.id) },
    aggregatePassed: true,
    selectedLanes: ['web'],
  };
  f.routes.set(exactCi(run.head_sha), listing('workflow_runs', [run]));
  f.routes.set(attemptRoute(run), structuredClone(run));
  f.routes.set(artifactsRoute(run), listing('artifacts', [artifact]));
  f.files.set(`${id}/release.json`, receipt);
  return { artifact, receipt };
}

function completeStaging(f, ci, id, outcome = 'not_applicable') {
  const run = {
    ...ci,
    id,
    run_attempt: 1,
    workflow_id: 102,
    head_sha: unrelated,
    path: '.github/workflows/staging-controller.yml',
    event: 'workflow_run',
    display_title: `${ci.head_sha} from CI ${ci.id} attempt ${ci.run_attempt}`,
    created_at: '2026-12-09T21:15:00Z',
  };
  const artifact = artifactFor(run, id + 1000, 'staging-completion-1');
  const receipt = {
    schema: 'jovie-staging-completion/v1',
    terminal: true,
    repository,
    sha: ci.head_sha,
    controllerRunId: String(id),
    controllerRunAttempt: '1',
    sourceCiRunId: String(ci.id),
    sourceCiRunAttempt: String(ci.run_attempt),
    outcome,
  };
  f.routes.set(`${prefix}/workflows/staging-controller.yml`, {
    id: run.workflow_id,
    path: run.path,
    name: 'Staging Controller',
    state: 'active',
  });
  f.routes.set(attemptRoute(run), structuredClone(run));
  f.routes.set(attemptRoute(ci), structuredClone(ci));
  f.routes.set(artifactsRoute(run), listing('artifacts', [artifact]));
  f.files.set(`${artifact.id}/staging-completion.json`, receipt);
  return { run, artifact, receipt };
}

test('stage selects the first-parent head with a verified sealed receipt', () => {
  const f = setup('staging');
  sealCi(f, ciRun(40, head), 90);
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: head, sourceRunId: '40', sourceAttempt: '2' },
  ]);
  assert.deepEqual(f.artifactCalls, ['90/release.json']);
  assert.equal(f.apiCalls.length, 3);
});

test('a successful newer CI run without a sealed receipt does not mask an older one', () => {
  const f = setup('staging');
  const newest = ciRun(40, head);
  sealCi(f, newest, 90);
  f.routes.set(artifactsRoute(newest), listing('artifacts', []));
  sealCi(f, ciRun(39, older), 89);
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: older, sourceRunId: '39', sourceAttempt: '2' },
  ]);
  assert.deepEqual(f.artifactCalls, ['89/release.json']);
});

test('a sealed non-Web receipt cannot replace an unstarted staging Web mutation', () => {
  const f = setup('staging');
  const { receipt } = sealCi(f, ciRun(40, head), 90);
  receipt.selectedLanes = ['mac', 'operations'];
  sealCi(f, ciRun(39, older), 89);
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: older, sourceRunId: '39', sourceAttempt: '2' },
  ]);
});

test('stage does not fall back when the latest CI evidence is invalid', () => {
  for (const corrupt of [
    ({ receipt }) => (receipt.provenance.sha = older),
    ({ receipt }) => (receipt.releaseRouting.sourceMainRunId = '99'),
    ({ receipt }) => (receipt.aggregatePassed = false),
    ({ receipt }) => (receipt.selectedLanes = [null]),
    ({ artifact }) => (artifact.expired = true),
    ({ artifact }) => (artifact.workflow_run.id = 19),
    ({ artifact }) => (artifact.workflow_run.head_repository_id = 19),
  ]) {
    const f = setup('staging');
    corrupt(sealCi(f, ciRun(40, head), 90));
    assert.throws(
      () => discoverCandidates(f.input),
      /sealed CI (artifact|receipt)/
    );
    assert.ok(!f.apiCalls.includes(exactCi(older)));
  }
});

test('stage rejects a mismatched attempt or a duplicated sealed receipt', () => {
  const f = setup('staging');
  const ci = ciRun(40, head);
  const { artifact } = sealCi(f, ci, 90);
  f.routes.get(attemptRoute(ci)).run_attempt = 1;
  assert.throws(() => discoverCandidates(f.input), /source CI attempt/);
  f.routes.get(attemptRoute(ci)).run_attempt = 2;
  f.routes.set(
    artifactsRoute(ci),
    listing('artifacts', [artifact, { ...artifact, id: 91 }])
  );
  assert.throws(() => discoverCandidates(f.input), /ambiguous sealed CI/);
});

test('production ranks resolved staging completions by first-parent SHA, not run order or checkout SHA', () => {
  const f = setup('production');
  const first = completeStaging(f, ciRun(40, head), 51);
  const second = completeStaging(f, ciRun(39, older), 52);
  f.routes.set(stagingRuns, listing('workflow_runs', [second.run, first.run]));
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: head, sourceRunId: '51', sourceAttempt: '1' },
  ]);
  assert.deepEqual(f.artifactCalls, ['1051/staging-completion.json']);
});

test('production considers superseded outcomes ineligible and skips unrelated runs without artifact reads', () => {
  const f = setup('production');
  const first = completeStaging(f, ciRun(40, head), 51, 'superseded');
  const second = completeStaging(f, ciRun(39, older), 52);
  const third = completeStaging(f, ciRun(38, unrelated), 53);
  f.routes.set(
    stagingRuns,
    listing('workflow_runs', [first.run, third.run, second.run])
  );
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: older, sourceRunId: '52', sourceAttempt: '1' },
  ]);
  assert.deepEqual(f.artifactCalls, [
    '1051/staging-completion.json',
    '1052/staging-completion.json',
  ]);
  assert.equal(f.apiCalls.filter(route => route.endsWith('.yml')).length, 1);
});

test('production run-name is not proof and conflicting eligible runs fail closed', () => {
  const f = setup('production');
  const ci = ciRun(40, head);
  const first = completeStaging(f, ci, 51);
  const second = completeStaging(f, ci, 52);
  first.run.display_title = `${head} from CI 99 attempt 2`;
  f.routes.set(stagingRuns, listing('workflow_runs', [first.run, second.run]));
  assert.throws(
    () => discoverCandidates(f.input),
    /does not match discovered source/
  );
  first.run.display_title = second.run.display_title;
  assert.throws(() => discoverCandidates(f.input), /ambiguous eligible/);
});

test('a truncated staging inventory requires cutoff coverage before accepting an older staging completion', () => {
  const f = setup('production');
  const olderCi = ciRun(39, older);
  const { run } = completeStaging(f, olderCi, 52);
  const fillers = Array.from({ length: 99 }, (_, index) => ({
    ...run,
    id: 100 + index,
    created_at: '2026-12-09T20:00:00Z',
    display_title: `${unrelated} from CI ${100 + index} attempt 1`,
  }));
  f.routes.set(stagingRuns, listing('workflow_runs', [run, ...fillers], 101));
  const activeCi = {
    ...ciRun(40, head),
    status: 'in_progress',
    conclusion: null,
  };
  const coverage = listing('workflow_runs', [activeCi]);
  f.routes.set(exactCi(head, false), coverage);
  f.routes.set(exactCi(older, false), listing('workflow_runs', [olderCi]));
  assert.deepEqual(discoverCandidates(f.input), [
    { sha: older, sourceRunId: '52', sourceAttempt: '1' },
  ]);
  assert.equal(f.apiCalls.length, 7);
  activeCi.created_at = '2026-12-09T20:00:00Z';
  assert.throws(
    () => discoverCandidates(f.input),
    /incomplete staging coverage/
  );
  activeCi.created_at = '2026-12-09T21:00:00Z';
  f.routes.set(exactCi(older, false), listing('workflow_runs', []));
  assert.throws(
    () => discoverCandidates(f.input),
    /incomplete staging coverage/
  );
});

test('invalid input or truncated exact inventories never report empty candidates', () => {
  const f = setup('staging', [head, head]);
  assert.throws(() => discoverCandidates(f.input), /invalid release evidence/);
  f.input.firstParent = [head];
  f.routes.set(exactCi(head), listing('workflow_runs', [], 1));
  assert.throws(
    () => discoverCandidates(f.input),
    /invalid upstream run listing/
  );
  f.routes.set(exactCi(head), listing('workflow_runs', []));
  assert.deepEqual(discoverCandidates(f.input), []);
});

test('wide first-parent ranges exhaust a bounded GET budget, not the full range', () => {
  const shas = Array.from({ length: 200 }, (_, i) =>
    i.toString(16).padStart(40, '0')
  );
  const f = setup('staging', shas);
  for (const sha of shas)
    f.routes.set(exactCi(sha), listing('workflow_runs', []));
  assert.throws(() => discoverCandidates(f.input), /API budget exhausted/);
  assert.equal(f.apiCalls.length, 16);
  assert.deepEqual(f.artifactCalls, []);
});
