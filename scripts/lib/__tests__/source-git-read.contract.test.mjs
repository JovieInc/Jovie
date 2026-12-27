import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { deriveSteps } from '../../preflight.mjs';
import { REFRESH_BASE, tokenedSteps } from './source-git-read.test-support.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const workflow = load(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../.github/workflows/source-validation.yml'
    ),
    'utf8'
  )
);
const TOKEN = 'ghs_fixture_token_value';
const BASIC = Buffer.from(`x-access-token:${TOKEN}`).toString('base64');
const cleanEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:GIT_|GITHUB_|GH_)/u.test(key)
    )
  ),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const git = (cwd, ...args) =>
  execFileSync(realGit, args, {
    cwd,
    env: cleanEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

/** @param {string} line */
const packet = line => (line.length + 4).toString(16).padStart(4, '0') + line;

/** Run the real build-scope step against a Git server that answers the first
 * reads with `statuses`, then serves the repository. `bad pack` accepts the
 * read and then sends a damaged download. */
async function runStep(t, statuses, { base = 'main' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'source-git-read-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'origin');
  const work = join(root, 'work');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  git(root, 'init', '-q', '-b', 'main', origin);
  git(origin, 'config', 'user.name', 'Fixture');
  git(origin, 'config', 'user.email', 'fixture@example.invalid');
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'base');
  git(root, 'clone', '-q', origin, work);
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'advanced');
  git(origin, 'update-server-info');

  const pending = [...statuses];
  const reads = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/info/refs') {
      reads.push(request.headers.authorization);
      const status = pending.shift();
      if (status === 'bad pack') {
        const tip = git(origin, 'rev-parse', 'main');
        response.setHeader(
          'content-type',
          'application/x-git-upload-pack-advertisement'
        );
        return response.end(
          `${packet('# service=git-upload-pack\n')}0000${packet(`${tip} refs/heads/main\0\n`)}0000`
        );
      }
      if (status) return response.writeHead(status).end();
    }
    if (path === '/git-upload-pack') {
      request.resume();
      response.setHeader(
        'content-type',
        'application/x-git-upload-pack-result'
      );
      return response.end(`${packet('NAK\n')}not a git pack at all`);
    }
    const file = join(origin, '.git', path);
    if (!existsSync(file)) return response.writeHead(404).end();
    return response.end(readFileSync(file));
  });
  await new Promise(done => {
    server.listen(0, '127.0.0.1', () => done(undefined));
  });
  const address = /** @type {import('node:net').AddressInfo} */ (
    server.address()
  );
  t.after(() => server.close());
  const url = `http://127.0.0.1:${address.port}/`;
  git(work, 'remote', 'set-url', 'origin', url);

  // A hook left by earlier PR code must not run while the token is in reach.
  const hooked = join(root, 'hooked');
  writeFileSync(
    join(work, '.git/hooks/reference-transaction'),
    `#!/bin/sh\ntouch "${hooked}"\n`,
    { mode: 0o755 }
  );
  const sleeps = join(root, 'sleeps');
  writeFileSync(sleeps, '');
  const calls = join(root, 'calls');
  writeFileSync(join(bin, 'sleep'), `#!/bin/sh\necho "$1" >> "${sleeps}"\n`, {
    mode: 0o755,
  });
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh\necho "argv $*" >> "${calls}"\nif [ "$1" = fetch ]; then touch "${calls}.fetched"; elif [ -e "${calls}.fetched" ]; then env >> "${calls}"; fi\nexec "${realGit}" "$@"\n`,
    { mode: 0o755 }
  );
  const step = workflow.jobs.coverage.steps.find(
    entry => entry.name === 'Select build-affecting diff'
  );
  const child = spawn(
    'bash',
    ['-ec', step.run.replaceAll('${{ github.base_ref }}', base)],
    {
      cwd: work,
      env: {
        ...cleanEnv,
        PATH: `${bin}:${process.env.PATH}`,
        GIT_READ: workflow.env.GIT_READ?.replaceAll('https://github.com/', url),
        GIT_READ_TOKEN: TOKEN,
        EXPECTED_HEAD: git(work, 'rev-parse', 'HEAD'),
        GITHUB_OUTPUT: join(root, 'output'),
      },
    }
  );
  let output = '';
  child.stdout.on('data', chunk => (output += chunk));
  child.stderr.on('data', chunk => (output += chunk));
  const status = await new Promise(done => child.on('close', done));

  // Checked in every scenario, success or failure.
  for (const [place, text] of [
    ['output', output],
    ['git config', readFileSync(join(work, '.git/config'), 'utf8')],
    ['git arguments or a later command', readFileSync(calls, 'utf8')],
  ])
    for (const secret of [TOKEN, BASIC])
      assert.ok(!text.includes(secret), `token found in ${place}`);
  return {
    status,
    output,
    reads,
    hooked: existsSync(hooked),
    sleeps: readFileSync(sleeps, 'utf8').split('\n').filter(Boolean),
    fetched:
      git(work, 'rev-parse', 'origin/main') ===
      git(origin, 'rev-parse', 'main'),
  };
}

test('a 403 then success fetches the base with the job token', async t => {
  const result = await runStep(t, [403]);
  assert.equal(result.status, 0, result.output);
  assert.ok(result.fetched);
  assert.deepEqual(result.reads, Array(2).fill(`basic ${BASIC}`));
  assert.deepEqual(result.sleeps, ['5']);
  assert.match(result.output, /returned error: 403/u);
  assert.equal(result.hooked, false);
});

for (const status of [403, 429, 503])
  test(`repeated ${status} fails the step after two more tries`, async t => {
    const result = await runStep(t, Array(9).fill(status));
    assert.equal(result.status, 128, result.output);
    assert.equal(result.reads.length, 3);
    assert.deepEqual(result.sleeps, ['5', '10']);
    assert.equal(result.fetched, false);
  });

// #30036 went red on this for a fault in no pull request (Dec 27, 2026).
test('a damaged download is tried again, at most twice', async t => {
  const once = await runStep(t, ['bad pack']);
  assert.match(once.output, /protocol error: bad pack header/u);
  assert.equal(once.status, 0, once.output);
  assert.ok(once.fetched);
  assert.deepEqual(once.sleeps, ['5']);
  const always = await runStep(t, Array(9).fill('bad pack'));
  assert.equal(always.status, 128, always.output);
  assert.equal(always.reads.length, 3);
  assert.deepEqual(always.sleeps, ['5', '10']);
  assert.equal(always.fetched, false);
});

test('a bad ref or a 404 fails at once', async t => {
  const badRef = await runStep(t, [], { base: 'no-such-branch' });
  assert.equal(badRef.status, 128, badRef.output);
  assert.match(badRef.output, /couldn't find remote ref no-such-branch/u);
  assert.equal(badRef.reads.length, 1);
  assert.deepEqual(badRef.sleeps, []);
  const missing = await runStep(t, [404]);
  assert.equal(missing.status, 128, missing.output);
  assert.equal(missing.reads.length, 1);
  assert.deepEqual(missing.sleeps, []);
});

/** Run the real history fetch in a shallow clone against a smart Git server
 * that corrupts the header of the first `badPacks` packs. */
async function runUnshallow(t, badPacks, { base = '' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'source-git-unshallow-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'origin');
  const work = join(root, 'work');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  git(root, 'init', '-q', '-b', 'main', origin);
  for (const [key, value] of [
    ['user.name', 'Fixture'],
    ['user.email', 'fixture@example.invalid'],
    ['uploadpack.allowFilter', 'true'],
  ])
    git(origin, 'config', key, value);
  for (const name of ['one', 'two', 'three']) {
    writeFileSync(join(origin, name), name);
    git(origin, 'add', name);
    git(origin, 'commit', '-q', '-m', name);
  }
  const baseSha = git(origin, 'rev-parse', 'HEAD~1');
  const shallowClone = ['clone', '-q', '--depth=1', '--filter=blob:none'];
  git(root, ...shallowClone, `file://${origin}`, work);
  git(work, 'symbolic-ref', '-d', 'refs/remotes/origin/HEAD');
  git(work, 'update-ref', '-d', 'refs/remotes/origin/main');

  let packs = 0;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    // It exits non-zero after sending a refusal, so read only its reply.
    const { stdout: reply } = spawnSync(realGit, ['http-backend'], {
      env: {
        ...cleanEnv,
        GIT_PROJECT_ROOT: join(origin, '.git'),
        GIT_HTTP_EXPORT_ALL: '1',
        GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
        HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
        CONTENT_TYPE: request.headers['content-type'] ?? '',
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: request.method,
      },
      input: Buffer.concat(chunks),
    });
    const split = reply.indexOf('\r\n\r\n');
    for (const line of reply.subarray(0, split).toString().split('\r\n')) {
      const [name, value] = line.split(': ');
      if (name !== 'Status') response.setHeader(name, value);
    }
    const body = reply.subarray(split + 4);
    const pack = body.indexOf('\u0001PACK');
    if (pack >= 0 && ++packs <= badPacks) body.write('JUNK', pack + 1);
    response.end(body);
  });
  await new Promise(done => {
    server.listen(0, '127.0.0.1', () => done(undefined));
  });
  t.after(() => server.close());
  const address = /** @type {import('node:net').AddressInfo} */ (
    server.address()
  );
  const url = `http://127.0.0.1:${address.port}/`;
  git(work, 'remote', 'set-url', 'origin', url);
  const sleeps = join(root, 'sleeps');
  writeFileSync(sleeps, '');
  writeFileSync(join(bin, 'sleep'), `#!/bin/sh\necho "$1" >> "${sleeps}"\n`, {
    mode: 0o755,
  });
  const state = () => ({
    head: git(work, 'rev-parse', 'HEAD'),
    refs: git(work, 'for-each-ref'),
    shallow: git(work, 'rev-parse', '--is-shallow-repository'),
  });
  const before = state();
  const step = Object.values(workflow.jobs)
    .flatMap(({ steps = [] }) => steps)
    .find(
      entry => entry.name === 'Fetch Aff tip and base history after restore'
    );
  const child = spawn('bash', ['-ec', step.run], {
    cwd: work,
    env: {
      ...cleanEnv,
      PATH: `${bin}:${process.env.PATH}`,
      GIT_READ: workflow.env.GIT_READ.replaceAll('https://github.com/', url),
      GIT_READ_TOKEN: TOKEN,
      BASE_REF: 'main',
      BASE_SHA: base || baseSha,
      HEAD_SHA: before.head,
    },
  });
  let output = '';
  child.stdout.on('data', chunk => (output += chunk));
  child.stderr.on('data', chunk => (output += chunk));
  const status = await new Promise(done => child.on('close', done));
  return {
    status,
    output,
    packs,
    before,
    after: state(),
    baseSha,
    base: () => git(work, 'rev-parse', 'origin/main'),
    commits: () => git(work, 'rev-list', '--count', 'HEAD'),
    fsck: () => git(work, 'fsck', '--connectivity-only'),
    sleeps: readFileSync(sleeps, 'utf8').split('\n').filter(Boolean),
  };
}

test('an unshallow fetch that gets a bad pack header runs again and completes', async t => {
  const result = await runUnshallow(t, 1);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /fatal: protocol error: bad pack header/u);
  assert.equal(result.packs, 2);
  assert.deepEqual(result.sleeps, ['5']);
  assert.equal(result.before.shallow, 'true');
  assert.equal(result.after.shallow, 'false');
  assert.equal(result.after.head, result.before.head);
  assert.equal(result.base(), result.baseSha);
  assert.equal(result.commits(), '3');
  result.fsck();
});

test('repeated bad pack headers fail after two more tries and change nothing', async t => {
  const result = await runUnshallow(t, 9);
  assert.equal(result.status, 128, result.output);
  assert.equal(result.packs, 3);
  assert.deepEqual(result.sleeps, ['5', '10']);
  assert.deepEqual(result.after, result.before);
  result.fsck();
});

test('an unshallow fetch of an unknown commit fails at once', async t => {
  const result = await runUnshallow(t, 0, { base: 'f'.repeat(40) });
  assert.equal(result.status, 128, result.output);
  assert.match(result.output, /not our ref/u);
  assert.deepEqual(result.sleeps, []);
  assert.deepEqual(result.after, result.before);
});

test('no step that runs PR code receives the token', () => {
  assert.match(workflow.env.GIT_READ, /https:\/\/github\.com\/\.extraheader/u);
  const steps = tokenedSteps(workflow);
  assert.ok(steps.some(({ step }) => step.name === REFRESH_BASE));
  for (const { job, step } of steps) {
    const label = `${job}: ${step.name}`;
    assert.equal(step.env.GIT_READ_TOKEN, '${{ github.token }}', label);
    assert.equal(step.run.split('bash -c "$GIT_READ" git ').length, 2, label);
    // PR code: the package manager, or a script read from the checkout.
    assert.doesNotMatch(
      step.run,
      /^[^#\n]*(?:\b(?:pnpm|npx|turbo)\s|\b(?:node|bash|python3?)\s+(?:--?[\w=-]+\s+)*(?:\.\/)?(?:\.github|scripts|apps|packages)\/)/mu,
      label
    );
  }
  for (const [job, { steps: all = [] }] of Object.entries(workflow.jobs))
    for (const step of all)
      if (step.run?.includes('$GIT_READ"'))
        assert.ok(step.env?.GIT_READ_TOKEN, `${job}: ${step.name}`);
  for (const step of Object.values(workflow.jobs).flatMap(
    ({ steps: all = [] }) => all
  ))
    if (step.uses?.startsWith('actions/checkout@'))
      assert.equal(step.with['persist-credentials'], false);
});

test('local preflight replays the plain fetch without the job token', () => {
  const steps = deriveSteps(
    readFileSync(
      resolve(
        import.meta.dirname,
        '../../../.github/workflows/source-validation.yml'
      ),
      'utf8'
    )
  );
  const refresh = steps.find(step => step.name === REFRESH_BASE);
  assert.equal(
    refresh.run,
    'set -euo pipefail\ngit fetch --no-tags origin "$BASE_REF"\n'
  );
  for (const step of steps) {
    assert.doesNotMatch(step.run, /\$GIT_READ"/u, step.name);
    assert.equal(step.env.GIT_READ_TOKEN, undefined, step.name);
  }
});
