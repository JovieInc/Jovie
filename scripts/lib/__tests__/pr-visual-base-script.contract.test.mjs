import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { load as loadYaml } from 'js-yaml';

const script = '.github/scripts/pr-visual-native-shards.mjs';
const { jobs } = /** @type {any} */ (
  loadYaml(readFileSync('.github/workflows/pr-visual-review.yml', 'utf8'))
);
const named = (job, pattern) =>
  jobs[job].steps.findIndex(step => pattern.test(step.name ?? ''));
const overlay = /main's native shard script/;
const step = jobs.route.steps[named('route', overlay)];

/** @param {{ base?: string, head?: string, fetched?: boolean }} copies */
function runStep({ base, head, fetched = true }) {
  const root = mkdtempSync(join(tmpdir(), 'base-script-'));
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const commit = (cwd, text) => {
    const file = join(cwd, script);
    mkdirSync(dirname(file), { recursive: true });
    if (text === undefined) rmSync(file, { force: true });
    else writeFileSync(file, text);
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '--allow-empty', '-m', 'commit');
  };
  try {
    const origin = join(root, 'origin');
    const work = join(root, 'work');
    mkdirSync(join(origin, '.github/scripts'), { recursive: true });
    git(origin, 'init', '-q', '-b', 'main');
    writeFileSync(join(origin, '.github/scripts/other.mjs'), 'other');
    commit(origin, base);
    git(root, 'clone', '-q', origin, work);
    git(work, 'checkout', '-q', '-b', 'branch');
    commit(work, head);
    if (!fetched) git(work, 'update-ref', '-d', 'refs/remotes/origin/main');
    const ran = spawnSync('bash', ['-c', step.run], {
      cwd: work,
      env: {
        ...env,
        BASE_REF: 'main',
        HEAD_SHA: git(work, 'rev-parse', 'HEAD'),
      },
      encoding: 'utf8',
    });
    const file = join(work, script);
    return {
      ok: ran.status === 0,
      text: existsSync(file) ? readFileSync(file, 'utf8') : undefined,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a branch older than the script gets the copy on main', () => {
  assert.deepEqual(runStep({ base: 'main copy' }), {
    ok: true,
    text: 'main copy',
  });
  assert.deepEqual(runStep({ base: 'main copy', fetched: false }), {
    ok: true,
    text: 'main copy',
  });
});

test('a branch with its own copy keeps it', () => {
  assert.deepEqual(runStep({ base: 'main copy', head: 'own copy' }), {
    ok: true,
    text: 'own copy',
  });
});

test('a script missing from both fails the job', () => {
  assert.equal(runStep({}).ok, false);
});

test('both jobs take the copy before they need it, and nothing lets the step pass by default', () => {
  assert.equal(step.if, undefined);
  assert.equal(step['continue-on-error'], undefined);
  assert.deepEqual(jobs.capture.steps[named('capture', overlay)], step);
  assert.ok(named('route', overlay) > named('route', /^Fetch exact head/));
  assert.ok(named('route', overlay) < named('route', /^Route changed files$/));
  assert.ok(
    named('capture', overlay) > named('capture', /^Verify exact PR head/)
  );
  assert.ok(
    named('capture', overlay) < named('capture', /^Setup visual capture/)
  );
});
