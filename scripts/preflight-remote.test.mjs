import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { SLOTS_BUSY_EXIT } from './lib/prepush-offload.mjs';
import { remoteHint } from './lib/remote-hint.mjs';
import {
  branchSlug,
  buildRemoteBundleUpload,
  buildRemoteScript,
  parseRemoteArgs,
} from './preflight-remote.mjs';

test('branchSlug is filesystem safe', () => {
  assert.equal(branchSlug('feat/a b'), 'feat__a__b');
  assert.equal(branchSlug('..x'), '_x');
});

test('parseRemoteArgs keeps preflight:changed args and extracts ours', () => {
  const a = parseRemoteArgs(
    ['--base', 'dev', '--body-file', 'b.md', '--no-push', '--no-coverage'],
    { JOVIE_REMOTE_PREFLIGHT_SLOTS: '3' }
  );
  assert.deepEqual(a.forward, ['--base', 'dev', '--no-coverage']);
  assert.equal(a.bodyFile, 'b.md');
  assert.equal(a.push, false);
  assert.equal(a.slots, 3);
  assert.equal(a.host, 'gem');
});

test('remote script gates on slots, uses nvmrc, and propagates exit status', () => {
  const s = buildRemoteScript({
    slug: 'feat__x',
    branch: 'feat/x',
    sha: 'a'.repeat(40),
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 4,
    forward: ['--no-coverage'],
    bodyB64: 'aGk=',
  });
  assert.match(s, /git clone --quiet --filter=blob:none /);
  assert.doesNotMatch(s, /git clone[^\n]*--(?:depth|shallow|filter=tree)/);
  assert.match(s, /seq 0 \$\(\(4 - 1\)\)/);
  assert.match(s, /nvm use/);
  assert.match(s, /pnpm preflight:changed '--no-coverage'/);
  assert.match(s, /--body-file/);
  assert.match(s, /exit \$rc/);
  assert.doesNotMatch(s, /~\/Jovie/);
});

test('resolves a host-owned remote preflight root before making a checkout', () => {
  const script = buildRemoteScript({
    slug: 'feature',
    branch: 'feature',
    sha: 'a'.repeat(40),
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 2,
    forward: [],
    bodyB64: '',
  });
  assert.match(script, /\.config\/jovie-lanes\/remote-preflight-root/);
  assert.ok(script.indexOf('df -Pk') < script.indexOf('git clone'));
  assert.ok(script.indexOf('flock -n 9') < script.indexOf('git clone'));
  assert.match(script, /clone_url='git@github\.com:JovieInc\/Jovie\.git'/);
  assert.match(
    script,
    /clone_url='https:\/\/github\.com\/JovieInc\/Jovie\.git'/
  );
  assert.ok(
    script.lastIndexOf('verify_storage_headroom\n') <
      script.indexOf('# 2. worktree')
  );
  assert.ok(
    script.indexOf('reserve "$REPO" "$DIR"') < script.indexOf('worktree add')
  );
  assert.match(script, /trap finish_gem_preflight EXIT/);
  assert.match(script, /retire "\$REPO" "\$DIR" --pid/);
});

test('bundle, checkout and temporary work share the configured private volume', () => {
  const suiteRoot = realpathSync(
    mkdtempSync(path.join(tmpdir(), 'pf-storage-'))
  );
  const home = path.join(suiteRoot, 'home');
  const volume = path.join(suiteRoot, 'volume');
  const config = path.join(home, '.config/jovie-lanes/remote-preflight-root');
  const legacy = path.join(home, 'wt/remote-preflight');
  const sha = 'a'.repeat(40);
  const bundleName = `${sha}.bundle`;
  const remote = buildRemoteScript({
    slug: 'feature',
    branch: 'feature',
    sha,
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 2,
    forward: [],
    bodyB64: '',
  });
  const prologue = remote.slice(0, remote.indexOf('REPO='));
  // Emulate an independent volume and its free-space readings. Every file
  // ownership, permission, symlink and canonical-path check runs for real.
  const shell = `stat() {
  if [ "$2" = %d ]; then
    if [ "$4" = "$HOME" ]; then echo root; else echo "$TEST_VOLUME"; fi
  elif [[ "$OSTYPE" = darwin* ]]; then
    command stat -f %Lp "$4"
  else
    command stat "$@"
  fi
}
df() { printf 'header\n/dev/test 1000000000 0 %s 0%% /dedicated\n' "$TEST_FREE_KB"; }
`;
  const bash = (script, { device = 'cache', free = 200_000_000 } = {}) =>
    spawnSync('bash', ['-c', shell + script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: home,
        TEST_FREE_KB: String(free),
        TEST_VOLUME: device,
      },
      input: 'test bundle',
    });
  try {
    mkdirSync(path.dirname(config), { recursive: true });
    mkdirSync(volume, { mode: 0o700 });
    assert.equal(bash(buildRemoteBundleUpload(sha)).status, 0);
    assert.equal(
      readFileSync(path.join(legacy, '.bundles', bundleName), 'utf8'),
      'test bundle'
    );

    writeFileSync(config, `${volume}\n`, { mode: 0o600 });
    const startup = bash(`${prologue}printf '%s\n' "$ROOT" "$TMPDIR"`);
    assert.equal(startup.status, 0, startup.stderr);
    assert.deepEqual(startup.stdout.trim().split('\n'), [
      volume,
      path.join(volume, '.tmp'),
    ]);
    assert.equal(bash(buildRemoteBundleUpload(sha)).status, 0);
    assert.equal(
      readFileSync(path.join(volume, '.bundles', bundleName), 'utf8'),
      'test bundle'
    );

    const interrupted = `cat() {
      if [ "$#" -gt 0 ]; then command cat "$@"; else printf 'partial'; return 42; fi
    }
`;
    assert.equal(bash(interrupted + buildRemoteBundleUpload(sha)).status, 42);
    assert.equal(
      readFileSync(path.join(volume, '.bundles', bundleName), 'utf8'),
      'test bundle'
    );

    const alternateSha = 'b'.repeat(40);
    const upload = buildRemoteBundleUpload(alternateSha);
    if (spawnSync('sh', ['-c', 'command -v flock']).status === 0) {
      const bundleRunner = buildRemoteScript({
        slug: 'feature',
        branch: 'feature',
        sha: alternateSha,
        originUrl: 'git@github.com:JovieInc/Jovie.git',
        slots: 2,
        forward: [],
        bodyB64: '',
        bundle: true,
      });
      const beforeClone = bundleRunner.slice(
        0,
        bundleRunner.indexOf('if [ ! -d "$REPO/.git" ]')
      );
      const wrongRoot = bash(beforeClone);
      assert.equal(wrongRoot.status, SLOTS_BUSY_EXIT);
      assert.match(wrongRoot.stderr, /commit bundle unavailable/);
    }
    assert.equal(bash(upload, { free: 65_000_000 }).status, SLOTS_BUSY_EXIT);
    assert.equal(bash(prologue, { device: 'root' }).status, SLOTS_BUSY_EXIT);
    chmodSync(volume, 0o755);
    assert.equal(bash(upload).status, SLOTS_BUSY_EXIT);
    chmodSync(volume, 0o700);
    const alias = path.join(suiteRoot, 'linked-volume');
    symlinkSync(volume, alias);
    writeFileSync(config, `${alias}\n`);
    assert.equal(bash(upload).status, SLOTS_BUSY_EXIT);
    assert.equal(
      existsSync(path.join(volume, '.bundles', `${alternateSha}.bundle`)),
      false
    );
    assert.equal(
      existsSync(path.join(legacy, '.bundles', `${alternateSha}.bundle`)),
      false
    );
  } finally {
    rmSync(suiteRoot, { force: true, recursive: true });
  }
});

test('remoteHint fires only above 2x cores', () => {
  assert.match(
    remoteHint({ load: 50, cores: 12, env: {} }),
    /preflight:remote/
  );
  assert.equal(remoteHint({ load: 20, cores: 12, env: {} }), null);
  assert.equal(remoteHint({ load: 99, cores: 12, env: { CI: '1' } }), null);
});

test('remote script runs preflight inside the agent-preflight slice when installed', () => {
  const s = buildRemoteScript({
    slug: 'feat__x',
    branch: 'feat/x',
    sha: 'a'.repeat(40),
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 2,
    forward: [],
    bodyB64: '',
  });
  assert.match(
    s,
    /agent-run" \] && RUN="\$HOME\/\.local\/bin\/agent-run preflight"/
  );
  assert.match(s, /timeout 45m nice -n 10 \$RUN pnpm preflight:changed/);
});

test('bundle mode fetches the shipped bundle and emits sha+tree evidence', () => {
  const s = buildRemoteScript({
    slug: 'feat__x',
    branch: 'feat/x',
    sha: 'b'.repeat(40),
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 2,
    forward: ['--fast'],
    bodyB64: '',
    bundle: true,
  });
  assert.match(s, /\.bundles\/b{40}\.bundle/);
  assert.match(s, /HEAD\^\{tree\}/);
  assert.match(s, /PREFLIGHT_REMOTE_EVIDENCE/);
  assert.ok(s.indexOf('commit bundle unavailable') < s.indexOf('git clone'));
  assert.match(buildRemoteBundleUpload('b'.repeat(40)), /mktemp[\s\S]+mv -f/);
  assert.equal(parseRemoteArgs(['--bundle']).push, false);
});

test('a full Gem hands off after the queue limit instead of queuing forever', () => {
  const s = buildRemoteScript({
    slug: 'feat__x',
    branch: 'feat/x',
    sha: 'c'.repeat(40),
    originUrl: 'git@github.com:JovieInc/Jovie.git',
    slots: 1,
    forward: ['--fast'],
    bodyB64: '',
    bundle: true,
    queueMaxSec: 1,
  });
  assert.match(s, new RegExp(`exit ${SLOTS_BUSY_EXIT}`));
  assert.equal(parseRemoteArgs(['--queue-max-sec', '90']).queueMaxSec, 90);
  assert.equal(parseRemoteArgs([]).queueMaxSec, 0);
  assert.deepEqual(
    parseRemoteArgs(['--queue-max-sec', '5', '--fast']).forward,
    ['--fast']
  );
  // Run only the slot gate with the single slot held by another process.
  if (spawnSync('sh', ['-c', 'command -v flock']).status !== 0) return;
  const gate = s.slice(
    s.indexOf('# 1. host-wide'),
    s.indexOf('verify_storage_headroom\n# 2. worktree')
  );
  const home = mkdtempSync(path.join(tmpdir(), 'gem-slots-'));
  mkdirSync(path.join(home, '.cache/gem-remote-preflight-slots'), {
    recursive: true,
  });
  try {
    const r = spawnSync(
      'flock',
      [
        path.join(home, '.cache/gem-remote-preflight-slots/slot-0.lock'),
        'bash',
        '-c',
        `${gate}\necho got-slot`,
      ],
      { encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: home } }
    );
    assert.equal(r.status, SLOTS_BUSY_EXIT, r.stderr);
    assert.match(r.stderr, /still busy after 1s; handing off/);
    assert.doesNotMatch(r.stdout, /got-slot/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
