import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { main } from './preflight-offline-prepare.mjs';

const lockText = "lockfileVersion: '9.0'\nimporters: {}\n";
const sha = value => createHash('sha256').update(value).digest('hex');

/**
 * @param {{ pnpmVersion?: string, installStatus?: number, npmrc?: string, pnpmfile?: boolean }} [options]
 */
function fixture(t, options = {}) {
  const {
    pnpmVersion = '9.15.9',
    installStatus = 0,
    npmrc,
    pnpmfile = false,
  } = options;
  const temp = mkdtempSync(
    path.join(os.tmpdir(), 'jovie-offline-preflight-test-')
  );
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const remote = path.join(temp, 'repo.git');
  const seed = path.join(temp, 'seed');
  const repo = path.join(temp, 'worktree');
  const store = path.join(temp, 'store');
  const bin = path.join(temp, 'bin');
  mkdirSync(bin);
  mkdirSync(path.join(store, 'files'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '--bare', remote]).status, 0);
  assert.equal(spawnSync('git', ['clone', remote, seed]).status, 0);
  const files = {
    '.nvmrc': `${process.version.slice(1)}\n`,
    '.npmrc': npmrc ?? 'engine-strict=false\n',
    '.gitignore': 'node_modules\n',
    'package.json': JSON.stringify({
      packageManager: 'pnpm@9.15.9',
      engines: { node: '>=24.24.0 <25' },
    }),
    'pnpm-lock.yaml': lockText,
    'pnpm-workspace.yaml': 'packages:\n  - apps/*\n',
    'apps/web/package.json': JSON.stringify({
      name: '@jovie/web',
      version: '1.0.0',
    }),
    'scripts/source.mjs': 'export const value = 1;\n',
  };
  if (pnpmfile)
    files['.pnpmfile.cjs'] = 'throw new Error("must not execute");\n';
  for (const [file, body] of Object.entries(files)) {
    const target = path.join(seed, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  assert.equal(
    spawnSync('git', ['config', 'user.email', 'test@example.invalid'], {
      cwd: seed,
    }).status,
    0
  );
  assert.equal(
    spawnSync('git', ['config', 'user.name', 'fixture'], { cwd: seed }).status,
    0
  );
  assert.equal(spawnSync('git', ['add', '.'], { cwd: seed }).status, 0);
  assert.equal(
    spawnSync('git', ['commit', '-m', 'fixture'], { cwd: seed }).status,
    0
  );
  assert.equal(
    spawnSync('git', ['worktree', 'add', repo, 'HEAD'], { cwd: seed }).status,
    0
  );
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: repo,
    encoding: 'utf8',
  }).stdout.trim();
  const receipt = path.join(temp, 'pnpm-receipt');
  writeFileSync(
    path.join(bin, 'pnpm'),
    `#!/bin/bash
if [[ "$*" == "--version" ]]; then echo "${pnpmVersion}"; exit 0; fi
printf '%s\\n' "$*" > "${receipt}"
env | sort > "${receipt}.env"
if [[ -n "\${DOPPLER_TOKEN:-}\${GH_TOKEN:-}\${GITHUB_TOKEN:-}" ]]; then exit 31; fi
if [[ "$*" != "install --offline --frozen-lockfile --ignore-scripts --store-dir ${store}" ]]; then exit 32; fi
if [[ "${installStatus}" != "0" ]]; then exit "${installStatus}"; fi
mkdir -p "$PWD/node_modules/.pnpm" "$PWD/apps/web/node_modules"
cp "$PWD/pnpm-lock.yaml" "$PWD/node_modules/.pnpm/lock.yaml"
`
  );
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  const args = [
    '--repo',
    repo,
    '--head',
    head,
    '--lock-sha256',
    sha(lockText),
    '--store-dir',
    store,
  ];
  return { temp, repo, store, bin, head, args, receipt };
}

test('installs only the exact frozen lock offline without scripts or inherited secrets', t => {
  const f = fixture(t);
  const result = main(f.args, {
    env: {
      PATH: `${f.bin}:${process.env.PATH}`,
      HOME: process.env.HOME,
      COREPACK_HOME: '/existing/corepack-cache',
      DOPPLER_TOKEN: 'must-not-propagate',
      GH_TOKEN: 'must-not-propagate',
      HTTP_PROXY: 'must-not-propagate',
    },
    log: () => {},
  });
  assert.equal(result, 0);
  assert.equal(
    readFileSync(f.receipt, 'utf8').trim(),
    `install --offline --frozen-lockfile --ignore-scripts --store-dir ${f.store}`
  );
  const childEnv = readFileSync(`${f.receipt}.env`, 'utf8');
  assert.doesNotMatch(
    childEnv,
    /DOPPLER_TOKEN|GH_TOKEN|HTTP_PROXY|must-not-propagate/u
  );
  assert.match(childEnv, /COREPACK_ENABLE_NETWORK=0/u);
  assert.match(childEnv, /COREPACK_HOME=\/existing\/corepack-cache/u);
  assert.match(childEnv, /npm_config_ignore_scripts=true/u);
  assert.match(childEnv, /npm_config_offline=true/u);
});

test('refuses an unknown argument before invoking pnpm', t => {
  const f = fixture(t);
  const result = main([...f.args, '--prefer-offline'], {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
});

test('refuses a mismatched candidate lock digest before invoking pnpm', t => {
  const f = fixture(t);
  const args = [...f.args];
  args[args.indexOf('--lock-sha256') + 1] = '0'.repeat(64);
  const result = main(args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
  assert.equal(
    readFileSync(path.join(f.repo, 'pnpm-lock.yaml'), 'utf8'),
    lockText
  );
});

test('allows task-source edits but rejects changed dependency inputs', t => {
  const f = fixture(t);
  writeFileSync(
    path.join(f.repo, 'scripts/source.mjs'),
    'export const value = 2;\n'
  );
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    0
  );

  const other = fixture(t);
  writeFileSync(
    path.join(other.repo, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@9.15.9', changed: true })
  );
  assert.equal(
    main(other.args, {
      env: { PATH: `${other.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
  assert.equal(existsSync(other.receipt), false);
});

test('refuses executable package-manager input', t => {
  const f = fixture(t, { pnpmfile: true });
  const result = main(f.args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
});

test('refuses unrecognized project npm configuration', t => {
  const f = fixture(t, {
    npmrc: 'registry=https://registry.example.invalid\n',
  });
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
});

test('does not retry an incomplete offline store through a network-enabled mode', t => {
  const f = fixture(t, { installStatus: 17 });
  const result = main(f.args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
  assert.equal(
    readFileSync(f.receipt, 'utf8').trim(),
    `install --offline --frozen-lockfile --ignore-scripts --store-dir ${f.store}`
  );
});

test('refuses a different pinned package-manager version before install', t => {
  const f = fixture(t, { pnpmVersion: '10.0.0' });
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
  assert.equal(existsSync(f.receipt), false);
});

test('refuses an install when the candidate lock copy differs', t => {
  const f = fixture(t);
  writeFileSync(
    path.join(f.bin, 'pnpm'),
    `#!/bin/bash
if [[ "$*" == "--version" ]]; then echo "9.15.9"; exit 0; fi
mkdir -p "$PWD/node_modules/.pnpm"
printf 'different\\n' > "$PWD/node_modules/.pnpm/lock.yaml"
`
  );
  chmodSync(path.join(f.bin, 'pnpm'), 0o755);
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
});
