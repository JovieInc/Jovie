import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CI_SKIP = /\$\{CI(?::-)?\}/;

/**
 * Child env for a local-only hook test.
 *
 * GitHub Actions sets CI, and scripts/hooks/warden-local-review.sh exits before
 * it invokes warden when that variable is set. Spreading process.env into the
 * child made the stub unreachable in the merge group (marker missing, strict
 * exit 0). Callers that want the CI skip pass CI in extraEnv.
 */
export function localHookChildEnv(extraEnv = {}, extraPath = '') {
  const env = { ...process.env };
  if (!Object.hasOwn(extraEnv, 'CI')) delete env.CI;
  Object.assign(env, extraEnv);
  env.PATH = `${extraPath}:${process.env.PATH ?? ''}`;
  return env;
}

/**
 * Empty git repository for a hook child's working directory.
 *
 * The warden hook fingerprints every non-ignored file in its repository before
 * and after the review and reports a changed fingerprint as superseded (strict
 * exit 1). Run in the live checkout, any file another test or structural
 * command writes meanwhile flips that verdict (JOV-18047). Pass the returned
 * path as the child's cwd; push it onto the caller's cleanup list. The repo
 * carries the checkout's warden.toml, which the hook reads from its own root.
 */
export function isolatedHookRepo(cleanup) {
  const directory = mkdtempSync(join(tmpdir(), 'jovie-hook-repo-'));
  cleanup.push(directory);
  const init = spawnSync('git', ['init', '-q', '-b', 'main', directory], {
    encoding: 'utf8',
  });
  if (init.status !== 0) throw new Error(`git init failed: ${init.stderr}`);
  const config = join(import.meta.dirname, '..', '..', 'warden.toml');
  if (existsSync(config)) copyFileSync(config, join(directory, 'warden.toml'));
  return directory;
}

const WARDEN_HOOK = /warden-local-review\.sh/;
const HOOK_SPAWN = /spawnSync\(\s*\w+,\s*\[script\b/g;

/** Warden hook tests that start the hook without an explicit cwd. */
export function wardenHookSpawnsWithoutCwd(root) {
  const directory = join(root, 'scripts/hooks');
  const missing = [];
  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.test.mjs')) continue;
    const source = readFileSync(join(directory, name), 'utf8');
    if (!WARDEN_HOOK.test(source)) continue;
    for (const match of source.matchAll(HOOK_SPAWN)) {
      const end = source.indexOf('});', match.index);
      const call = source.slice(match.index, end === -1 ? undefined : end);
      if (!/\bcwd\b/.test(call)) {
        const line = source.slice(0, match.index).split('\n').length;
        missing.push(`${name}:${line}`);
      }
    }
  }
  return missing;
}

/** Hook tests whose script skips on CI but whose test does not use localHookChildEnv. */
export function localHookTestsMissingCiIsolation(root) {
  const directory = join(root, 'scripts/hooks');
  const missing = [];
  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.sh')) continue;
    const source = readFileSync(join(directory, name), 'utf8');
    if (!CI_SKIP.test(source)) continue;
    const testName = name.replace(/\.sh$/, '.test.mjs');
    let testSource = '';
    try {
      testSource = readFileSync(join(directory, testName), 'utf8');
    } catch {
      missing.push(testName);
      continue;
    }
    if (!testSource.includes('local-hook-child-env')) missing.push(testName);
  }
  return missing;
}
