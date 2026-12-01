import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, expect } from 'vitest';
import { resolveGoldenPathSourceScope } from '../golden-path-source-scope.mjs';

export const root = resolve(import.meta.dirname, '../../..');
const temporary = [];
afterEach(() => {
  for (const path of temporary.splice(0))
    rmSync(path, { recursive: true, force: true });
});

export function fixture(paths = ['docs/company/shipping.md']) {
  const dir = mkdtempSync(join(tmpdir(), 'golden-source-scope-'));
  temporary.push(dir);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.com',
    GIT_COMMITTER_NAME: 'fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.com',
  };
  const git = (...args) =>
    execFileSync('git', args, {
      maxBuffer: 256 * 1024 * 1024,
      cwd: dir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'README.md'), 'base');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('remote', 'add', 'origin', dir);
  git('checkout', '-qb', 'candidate');
  for (const path of paths) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), 'change');
  }
  git('add', '.');
  git('commit', '--allow-empty', '-qm', 'candidate');
  const head = git('rev-parse', 'HEAD');
  const event = /** @type {Record<string, any>} */ ({
    pull_request: { base: { sha: base, ref: 'main' }, head: { sha: head } },
  });
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'pnpm'),
    '#!/usr/bin/env node\nrequire("node:fs").appendFileSync(process.env.CALLS, JSON.stringify(process.argv.slice(2))+"\\n"); process.exit(Number(process.env.FIXTURE_TEST_EXIT || 0));\n'
  );
  chmodSync(join(bin, 'pnpm'), 0o755);
  return { dir, env, git, base, head, event, bin };
}

export function gate(f, overrides = {}, verifyDirectProof = true) {
  const eventPath = join(f.dir, 'event.json');
  writeFileSync(eventPath, JSON.stringify(f.event));
  const calls = join(f.dir, 'calls.jsonl');
  const receipt = join(f.dir, 'receipt.json');
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'scripts/golden-path-lock.mjs'),
      'merge-gate',
      '--receipt',
      receipt,
    ],
    {
      cwd: f.dir,
      encoding: 'utf8',
      env: {
        ...f.env,
        PATH: `${f.bin}:${process.env.PATH}`,
        CALLS: calls,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_SHA: f.head,
        ...overrides,
      },
    }
  );
  const proof = resolveGoldenPathSourceScope(
    {
      ...f.env,
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_SHA: f.head,
      ...overrides,
    },
    f.dir
  );
  if (verifyDirectProof)
    expect(JSON.parse(readFileSync(receipt, 'utf8')).sourceScope).toEqual(
      proof
    );
  return {
    ...result,
    calls: readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map(text => JSON.parse(text)),
    receipt: JSON.parse(readFileSync(receipt, 'utf8')),
  };
}
