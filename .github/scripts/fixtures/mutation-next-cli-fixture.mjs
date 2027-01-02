import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordEvidenceAttempt } from '../../../scripts/lib/mutation-sweep-attempt.mjs';
import { main } from '../mutation-next-target-cli.mjs';
import { fakeFetch } from './mutation-next-cli-fetch.mjs';
import { storedZip as zip } from './stored-zip.mjs';

// JOV-18423: the CLI runs in this process against a per-case repository copy,
// with the same environment, PATH, exit code, GITHUB_OUTPUT and stdout a
// spawned `node mutation-next-target-cli.mjs <mode>` would see. Only node's
// start-up and the fixture's own git/python setup processes are gone.
const FILE = 'packages/ui/atoms/form.tsx';
const BASE = 'repos/JovieInc/Jovie';
const SHA = 'a'.repeat(40);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value)}\n`);
};
const which = binary =>
  execFileSync('sh', ['-c', `command -v ${binary}`], {
    encoding: 'utf8',
  }).trim();

const REQUEST = Object.freeze({
  requestId: 'jov-12636-form-next',
  file: FILE,
  maxFiles: 1,
  predecessor: Object.freeze({
    runId: '400',
    runAttempt: '1',
    sha: SHA,
    cacheKey: 'mutation-sweep-portable-v2-400-1',
    artifactName: 'mutation-sweep-400',
  }),
});

// One committed repository per process; every case gets a byte copy, so the
// tested SHA and tracked files match the per-case `git init` it replaces.
let template;
function repositoryTemplate() {
  if (template) return template;
  const root = mkdtempSync(join(tmpdir(), 'mutation-next-cli-template-'));
  process.once('exit', () => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const binary of ['git', 'python3'])
    symlinkSync(which(binary), join(bin, binary));
  const repo = join(root, 'repo');
  write(join(repo, '.github/mutation-next-targets.json'), {
    schema: 'jovie.mutation-next-targets/v1',
    requests: [REQUEST],
  });
  mkdirSync(dirname(join(repo, FILE)), { recursive: true });
  writeFileSync(join(repo, FILE), 'export const fixture = "Form → receipt";\n');
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-11-16T14:00:00Z',
        GIT_COMMITTER_DATE: '2026-11-16T14:00:00Z',
      },
    }).trim();
  git('init', '-b', 'main', '--quiet');
  git('add', '.github/mutation-next-targets.json', FILE);
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '--quiet',
    '-m',
    'Fixture'
  );
  template = { bin, repo, testedSha: git('rev-parse', 'HEAD') };
  return template;
}

const HANDOFF = 'Mutation handoff: ';
const CLI = fileURLToPath(
  new URL('../mutation-next-target-cli.mjs', import.meta.url)
);
const PRELOAD = fileURLToPath(
  new URL('./mutation-next-cli-fetch.mjs', import.meta.url)
);

/** Run one CLI mode in-process with exactly the child's environment. */
async function invoke(cwd, env, routes, callsPath, mode) {
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();
  const savedFetch = globalThis.fetch;
  const savedOut = process.stdout.write;
  const savedErr = process.stderr.write;
  const savedExitCode = process.exitCode;
  let stdout = '';
  let stderr = '';
  process.stdout.write = function (chunk, ...rest) {
    const text = String(chunk);
    if (text.startsWith(HANDOFF)) {
      stdout += text;
      return true;
    }
    return savedOut.call(this, chunk, ...rest);
  };
  process.stderr.write = chunk => {
    stderr += String(chunk);
    return true;
  };
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, env);
  globalThis.fetch = fakeFetch(() => routes, callsPath);
  process.chdir(cwd);
  let status;
  try {
    status = await main(mode);
  } catch (error) {
    // An escape from main() is an uncaught error: node exits 1.
    stderr += `${error?.stack ?? error}\n`;
    status = 1;
  } finally {
    process.chdir(savedCwd);
    globalThis.fetch = savedFetch;
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    process.stdout.write = savedOut;
    process.stderr.write = savedErr;
    process.exitCode = savedExitCode;
  }
  return { status, stdout, stderr };
}

function fixture() {
  const shared = repositoryTemplate();
  const cwd = mkdtempSync(join(tmpdir(), 'mutation-next-cli-'));
  cpSync(shared.repo, cwd, { recursive: true });
  const stateDir = join(cwd, '.cache/jovie-mutation');
  const runner = join(cwd, 'runner');
  const routes = {};
  const callsPath = join(cwd, 'calls.jsonl');
  const output = join(cwd, 'output');
  const request = structuredClone(REQUEST);
  const testedSha = shared.testedSha;
  const state = {
    schemaVersion: 1,
    modules: {},
    sweepSequences: { 'packages/ui': 4 },
    receiptProbe: 'Preserve UTF-8 bytes → exact ZIP digest',
  };
  write(join(stateDir, 'sweep-state.json'), state);
  const set = (path, json) => {
    routes[path] = { json };
  };
  let artifactId = 1000;
  function artifact(name, runId, sha, files) {
    const id = artifactId++;
    const bytes = zip(files);
    const metadata = {
      id,
      name,
      expired: false,
      digest: `sha256:${hash(bytes)}`,
      workflow_run: { id: Number(runId), head_sha: sha },
    };
    routes[`${BASE}/actions/artifacts/${id}/zip`] = {
      binary: bytes.toString('base64'),
    };
    return metadata;
  }
  function listing(name, entries) {
    set(
      `${BASE}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=100`,
      {
        total_count: entries.length,
        artifacts: entries,
      }
    );
  }
  function publication(pred, savedState, history = '', measurement = null) {
    const run = {
      id: Number(pred.runId),
      run_attempt: Number(pred.runAttempt),
      head_sha: pred.sha,
      head_branch: 'main',
      head_repository: { full_name: 'JovieInc/Jovie' },
      repository: { full_name: 'JovieInc/Jovie' },
      path: '.github/workflows/mutation-diff.yml',
      status: 'completed',
      conclusion: 'success',
      event: 'workflow_dispatch',
    };
    const steps = [
      'Score the next modules',
      'Snapshot sweep state and survivor tasks',
      'Save sweep state',
      'Upload sweep state and survivor tasks',
    ].map(name => ({
      name,
      status: 'completed',
      conclusion: 'success',
    }));
    set(`${BASE}/actions/runs/${run.id}`, run);
    set(`${BASE}/actions/runs/${run.id}/attempts/${run.run_attempt}`, run);
    set(
      `${BASE}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
      {
        total_count: 1,
        jobs: [
          {
            id: run.id + 100,
            run_id: run.id,
            run_attempt: run.run_attempt,
            head_sha: pred.sha,
            status: 'completed',
            name: 'Rolling mutation sweep',
            steps,
          },
        ],
      }
    );
    const stateText = `${JSON.stringify(savedState)}\n`;
    const receipt = {
      schema: 'jovie.mutation-producer-receipt/v1',
      sha: pred.sha,
      runId: pred.runId,
      runAttempt: pred.runAttempt,
      cacheKey: pred.cacheKey,
      runtime: { node: '24.22.3' },
      scope: { kind: 'ui', include: FILE, maxFiles: 1 },
      stateSha256: hash(stateText),
      attemptsSha256: hash(history),
    };
    const files = {
      'producer-receipt.json': JSON.stringify(receipt),
      'sweep-state.json': stateText,
      'sweep-state.json.runs.jsonl': history,
    };
    if (measurement)
      files['next-target-result.json'] = JSON.stringify(measurement);
    const meta = artifact(pred.artifactName, pred.runId, pred.sha, files);
    set(`${BASE}/actions/runs/${run.id}/artifacts?per_page=100`, {
      total_count: 1,
      artifacts: [meta],
    });
    set(
      `${BASE}/actions/caches?key=${encodeURIComponent(pred.cacheKey)}&ref=refs%2Fheads%2Fmain&per_page=100`,
      {
        total_count: 1,
        actions_caches: [{ key: pred.cacheKey, ref: 'refs/heads/main' }],
      }
    );
    return meta;
  }
  listing(`mutation-next-claim-${request.requestId}`, []);
  const predecessorArtifact = publication(request.predecessor, state);
  let invocation = 0;
  const childEnv = () => ({
    PATH: shared.bin,
    RUNNER_TEMP: runner,
    GITHUB_OUTPUT: output,
    JOVIE_API_STATE_DIR: join(cwd, 'api-state'),
    JOVIE_GITHUB_CREDENTIAL: `fixture-${invocation++}`,
    GITHUB_REPOSITORY: 'JovieInc/Jovie',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ID: '500',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: testedSha,
    GH_TOKEN: 'fixture-token',
  });
  async function run(mode, extra = {}) {
    writeFileSync(output, '');
    const result = await invoke(
      cwd,
      { ...childEnv(), ...extra },
      routes,
      callsPath,
      mode
    );
    return { ...result, output: readFileSync(output, 'utf8') };
  }
  // The shipped entry point, spawned exactly as before: proves the in-process
  // runs above see what `node mutation-next-target-cli.mjs <mode>` sees.
  function spawnRun(mode, extra = {}) {
    writeFileSync(output, '');
    const routesPath = join(cwd, 'routes.json');
    writeFileSync(routesPath, JSON.stringify(routes));
    const result = spawnSync(
      process.execPath,
      ['--import', PRELOAD, CLI, mode],
      {
        cwd,
        encoding: 'utf8',
        env: {
          ...childEnv(),
          MUTATION_NEXT_FAKE_FETCH: '1',
          FAKE_GH_ROUTES: routesPath,
          FAKE_GH_CALLS: callsPath,
          ...extra,
        },
      }
    );
    return { ...result, output: readFileSync(output, 'utf8') };
  }
  function publishClaim() {
    const value = read(join(runner, 'mutation-next/claim.json'));
    const meta = artifact(
      `mutation-next-claim-${request.requestId}`,
      value.runId,
      value.transportSha,
      { 'claim.json': JSON.stringify(value) }
    );
    listing(meta.name, [meta]);
    return value;
  }
  function score(value) {
    state.sweepSequences['packages/ui'] = value.previousSequence + 1;
    const at = '2026-11-16T14:00:00.000Z';
    const recorded = recordEvidenceAttempt({
      state,
      file: FILE,
      blob: SHA,
      sha: testedSha,
      at,
      durationMs: 1000,
      source: 'export const fixture = true;',
      tests: ['atoms/form.test.tsx'],
      baseline: { files: { [FILE]: { floor: 80 } } },
      equivalents: { schemaVersion: 1, entries: [] },
      configDigest: 'a'.repeat(64),
      runId: state.sweepSequences['packages/ui'],
      timedOut: false,
      unchanged: true,
      mutants: Array.from({ length: 35 }, (_, id) => ({
        id: String(id),
        status: 'Killed',
        mutatorName: 'BooleanLiteral',
      })),
      receipt: {
        configDigest: 'a'.repeat(64),
        selectionDigest: 'b'.repeat(64),
        inputDigest: 'c'.repeat(64),
        inputs: [FILE],
        unresolvedInputs: [],
      },
    });
    assert.equal(recorded.entry.status, 'scored');
    const entry = recorded.entry;
    const history = `${JSON.stringify({
      at,
      file: FILE,
      sha: testedSha,
      mode: 'sweep',
      durationMs: 1000,
      status: entry.status,
      score: entry.score,
      valid: entry.valid,
      survived: entry.survived,
      ratchet: recorded.verdict.status,
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/500',
    })}\n`;
    write(join(stateDir, 'sweep-state.json'), state);
    writeFileSync(join(stateDir, 'sweep-state.json.runs.jsonl'), history);
    return history;
  }
  /** The current run's own publication coordinates (run 500, attempt 1). */
  const current = (overrides = {}) => ({
    runId: '500',
    runAttempt: '1',
    sha: testedSha,
    cacheKey: 'mutation-sweep-portable-v2-500-1',
    artifactName: 'mutation-sweep-500',
    ...overrides,
  });
  /** Select, claim, verify, begin, score and finish one measurement. */
  async function measure() {
    assert.match((await run('select')).output, /selected=true/u);
    const claim = publishClaim();
    assert.equal((await run('verify-claim')).status, 0);
    assert.equal((await run('begin')).status, 0);
    const history = score(claim);
    assert.equal((await run('finish')).status, 0);
    const result = read(join(stateDir, 'next-target-result.json'));
    return { claim, history, result };
  }
  /** Live producer inventory: only run 500 is in progress. */
  function producerInventory() {
    for (const status of ['in_progress', 'pending', 'queued'])
      set(
        `${BASE}/actions/workflows/mutation-diff.yml/runs?status=${status}&branch=main&per_page=100`,
        {
          total_count: status === 'in_progress' ? 1 : 0,
          workflow_runs: status === 'in_progress' ? [{ id: 500, status }] : [],
        }
      );
  }
  const calls = () =>
    existsSync(callsPath)
      ? readFileSync(callsPath, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return {
    cwd,
    callsPath,
    calls,
    stateDir,
    runner,
    routes,
    request,
    state,
    testedSha,
    predecessorArtifact,
    run,
    spawnRun,
    current,
    measure,
    producerInventory,
    artifact,
    listing,
    publication,
    publishClaim,
    score,
    close: () => rmSync(cwd, { recursive: true, force: true }),
  };
}

export { BASE, fixture, read, write };
