import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

/** Runs workflow step shell in a temp workspace with stub tools on PATH. */
export function runStep(
  run: string,
  stubs: Record<string, string>,
  env: Record<string, string> = {},
  cwd?: string
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'jovie-step-')));
  roots.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  mkdirSync(join(root, 'apps/web'), { recursive: true });
  for (const [tool, body] of Object.entries(stubs))
    writeFileSync(
      join(bin, tool),
      `#!/bin/bash\necho "${tool} $*" >> "${root}/calls.log"\n${body}\n`,
      { mode: 0o755 }
    );
  const result = spawnSync('bash', ['-c', run], {
    cwd: cwd ?? root,
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: root,
      RUNNER_TEMP: root,
      GITHUB_WORKSPACE: root,
      GITHUB_ENV: join(root, 'github-env'),
      NODE_ENV: 'test',
      ...env,
    },
  });
  const calls = existsSync(join(root, 'calls.log'))
    ? readFileSync(join(root, 'calls.log'), 'utf8')
    : '';
  return { ...result, calls, root };
}

export async function withLiveServer(
  run: (pid: string, exited: Promise<unknown[]>) => Promise<void>
) {
  const child = spawn('sleep', ['30'], { stdio: 'ignore' });
  const exited = once(child, 'exit');
  try {
    await once(child, 'spawn');
    await run(String(child.pid), exited);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
}
