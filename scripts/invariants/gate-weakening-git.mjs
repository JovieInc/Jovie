import { spawnSync } from 'node:child_process';

export function git(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    code: result.status ?? 1,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

export const verifyRef = (cwd, ref) =>
  git(cwd, ['rev-parse', '--verify', '--quiet', ref]).code === 0;

export function showFile(cwd, ref, path) {
  const shown = git(cwd, ['show', `${ref}:${path}`]);
  if (shown.code !== 0) throw new Error(`cannot read ${ref}:${path}`);
  return shown.stdout;
}
