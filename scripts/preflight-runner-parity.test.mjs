import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  classifyOutcome,
  createSandboxA,
  sandboxAEnv,
} from './lib/preflight-parity.mjs';

function isWrapperScript(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(2);
    readSync(handle, head, 0, 2, 0);
    return head.toString('latin1') === '#!';
  } finally {
    closeSync(handle);
  }
}

/**
 * Self-test for TIM-248 unit 5, sandbox A. The fixture below is the defect
 * itself, kept in the tree: a suite that shells out to `git commit` and never
 * sets an identity. It passes on a developer machine, because every developer
 * machine has one, and it dies on a runner with `fatal: empty ident name` —
 * which is how #28935 burned its first attempt.
 *
 * Nothing here touches the real host configuration. Identity is injected into
 * the passing run and dropped from the sandboxed one, so the only variable
 * between the two runs is the environment the sandbox reproduces.
 */

const FIXTURE = `
// The defect, kept in the tree: a fixture that commits without ever setting an
// identity. It passes wherever the machine has one and dies on a runner.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = mkdtempSync(join(tmpdir(), 'parity-fixture-'));
const git = (...args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
git('init', '-q', '-b', 'main');
writeFileSync(join(repo, 'a.txt'), 'a\\n');
git('add', '-A');
try {
  git('commit', '-qm', 'fixture');
} catch (error) {
  // git's own words are what the parity summary reports, so surface them.
  console.error(String(error.stderr || error.message));
  process.exit(1);
}
console.log('committed');
`;
function fixtureTree() {
  const root = mkdtempSync(join(tmpdir(), 'parity-selftest-'));
  mkdirSync(join(root, 'home', '.config'), { recursive: true });
  const suite = join(root, 'fixture.mjs');
  writeFileSync(suite, FIXTURE);
  // A host config the sandbox must not see: if this leaked in, the "no
  // identity" run would pass and the sandbox would prove nothing.
  const hostConfig = join(root, 'host-gitconfig');
  writeFileSync(
    hostConfig,
    '[commit]\n\tgpgsign = false\n[alias]\n\tparityhost = status\n'
  );
  // The sandbox tree is built the same way the CLI builds it, so this test
  // exercises the shipped environment rather than a copy of it.
  const paths = createSandboxA(root, {
    mkdirSync,
    chmodSync,
    writeFileSync,
    existsSync,
    isWrapper: isWrapperScript,
  });
  return { root, suite, hostConfig, paths };
}

/** A developer machine: it has an identity, whether or not the suite sets one. */
const developerIdentity = {
  GIT_AUTHOR_NAME: 'Dev Machine',
  GIT_AUTHOR_EMAIL: 'dev@example.com',
  GIT_COMMITTER_NAME: 'Dev Machine',
  GIT_COMMITTER_EMAIL: 'dev@example.com',
};

function runSuite(suite, env) {
  const result = spawnSync('node', [suite], {
    env: /** @type {NodeJS.ProcessEnv} */ (env),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return {
    code: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

test('the same fixture passes with a developer identity and fails without one', () => {
  const tree = fixtureTree();
  try {
    const host = runSuite(tree.suite, {
      ...process.env,
      ...developerIdentity,
      GIT_CONFIG_GLOBAL: tree.hostConfig,
      GIT_CONFIG_SYSTEM: '/dev/null',
    });
    assert.equal(
      host.code,
      0,
      `the developer-machine run must pass, otherwise the fixture proves nothing:\n${host.output}`
    );

    const sandboxed = runSuite(
      tree.suite,
      sandboxAEnv({ ...process.env, ...developerIdentity }, tree.paths)
    );
    assert.notEqual(
      sandboxed.code,
      0,
      `sandbox A must reproduce the absent identity instead of inheriting one:\n${sandboxed.output}`
    );
    assert.match(
      sandboxed.output,
      /empty ident name|Author identity unknown|auto-detection is disabled/
    );

    const verdict = classifyOutcome({
      code: sandboxed.code,
      output: sandboxed.output,
    });
    assert.equal(verdict.outcome, 'failed');
    assert.match(
      verdict.firstLine,
      /empty ident name|Author identity unknown|auto-detection is disabled/
    );
  } finally {
    rmSync(tree.root, { recursive: true, force: true });
  }
});

test('the sandbox isolates host git config instead of mutating it', () => {
  const tree = fixtureTree();
  try {
    const host = spawnSync(
      'git',
      ['config', '--global', '--get', 'alias.parityhost'],
      {
        env: {
          ...process.env,
          HOME: tree.paths.home,
          GIT_CONFIG_GLOBAL: tree.hostConfig,
          GIT_CONFIG_SYSTEM: '/dev/null',
        },
        encoding: 'utf8',
      }
    );
    assert.equal(
      host.stdout.trim(),
      'status',
      'the host config fixture is readable'
    );

    const sandboxed = spawnSync(
      'git',
      ['config', '--global', '--get', 'alias.parityhost'],
      {
        env: /** @type {NodeJS.ProcessEnv} */ (
          sandboxAEnv(
            { ...process.env, GIT_CONFIG_GLOBAL: tree.hostConfig },
            tree.paths
          )
        ),
        encoding: 'utf8',
      }
    );
    assert.notEqual(
      sandboxed.status,
      0,
      'sandbox A must resolve a different global config than the host'
    );
    assert.equal(sandboxed.stdout.trim(), '');
  } finally {
    rmSync(tree.root, { recursive: true, force: true });
  }
});
