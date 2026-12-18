import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const lockText = "lockfileVersion: '9.0'\nimporters: {}\n";
export const sha = value => createHash('sha256').update(value).digest('hex');

/**
 * @param {{ pnpmVersion?: string, installStatus?: number, npmrc?: string, pnpmfile?: boolean }} [options]
 */
export function fixture(t, options = {}) {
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
  const gitDir = path.resolve(
    repo,
    readFileSync(path.join(repo, '.git'), 'utf8')
      .slice('gitdir: '.length)
      .trim()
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
  return { temp, repo, store, bin, gitDir, head, args, receipt };
}
