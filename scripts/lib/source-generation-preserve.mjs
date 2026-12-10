/**
 * Same-shard preservation of the source-head dependency generation
 * (TIM-210 / JOV-182 remainder).
 *
 * The `source-contracts` shard installs the source head's dependencies, then
 * merges the trusted base, and the merge moves the dependency inputs, so it
 * installs a merged generation (~55 s), validates the trusted-base contracts,
 * and finally resets to the source head and installs the head generation
 * again (~55 s) to rebuild a tree it already had at job start.
 *
 * This module keeps that first generation instead. `capture` moves the
 * workspace's `node_modules` trees out of the workspace before the merged
 * install; `restore` moves them back after the head reset. Nothing is copied,
 * published, or shared: each shard preserves its own generation under
 * `$RUNNER_TEMP`, so a saved generation cannot be read by another shard, run,
 * or ref, and an install cannot reach it because it lives outside the
 * workspace.
 *
 * Every failure mode is a fallback, never a job failure: a missing manifest, a
 * digest that does not match the expected source head, a truncated tree, a
 * failed move, or too little free disk all leave the caller's existing
 * reinstall step in charge.
 *
 * api-budget: none - local filesystem only, no network.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MANIFEST_NAME = 'generation-manifest.json';
export const MANIFEST_VERSION = 1;

/** A merged install plus the preserved generation must both fit. */
const MIN_FREE_BYTES = 2 * 1024 * 1024 * 1024;
/** Deep enough for `node_modules` at the root and in workspace packages. */
const MAX_SCAN_DEPTH = 3;

/**
 * Workspace-relative `node_modules` directories, shallowest first.
 * @param {string} workspace
 * @param {number} [depth]
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function findNodeModulesDirs(workspace, depth = 0, prefix = '') {
  const found = [];
  const at = join(workspace, prefix);
  let entries;
  try {
    entries = readdirSync(at);
  } catch {
    return found;
  }
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry}` : entry;
    if (entry === 'node_modules') {
      found.push(rel);
      continue;
    }
    if (entry.startsWith('.git')) continue;
    if (depth >= MAX_SCAN_DEPTH) continue;
    if (!isDirectory(join(workspace, rel))) continue;
    found.push(...findNodeModulesDirs(workspace, depth + 1, rel));
  }
  return found;
}

/** @param {string} path */
function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Browsers are baked into the hosted image and selected by
 * `PLAYWRIGHT_BROWSERS_PATH`; a restored generation is only usable if that
 * binding still resolves, so it is recorded with the generation.
 * @param {NodeJS.ProcessEnv} env
 */
export function captureBrowserBinding(env = process.env) {
  const path = String(env.PLAYWRIGHT_BROWSERS_PATH ?? '').trim();
  if (!path) return { path: null, present: false };
  return { path, present: isDirectory(path) };
}

/**
 * @param {{
 *   workspace: string,
 *   preserveDir: string,
 *   digest: string,
 *   env?: NodeJS.ProcessEnv,
 *   freeBytes?: number,
 * }} args
 * @returns {{ captured: boolean, reason: string, paths: string[] }}
 */
export function captureGeneration({
  workspace,
  preserveDir,
  digest,
  env = process.env,
  freeBytes,
}) {
  if (!digest)
    return { captured: false, reason: 'no expected digest', paths: [] };
  const paths = findNodeModulesDirs(workspace);
  if (paths.length === 0)
    return {
      captured: false,
      reason: 'no dependency generation to preserve',
      paths: [],
    };

  const free = freeBytes ?? freeBytesAt(preserveDir);
  if (free < MIN_FREE_BYTES)
    return {
      captured: false,
      reason: `only ${Math.floor(free / 1048576)} MB free, need ${MIN_FREE_BYTES / 1048576} MB for a parallel generation`,
      paths: [],
    };

  try {
    rmSync(preserveDir, { recursive: true, force: true });
    mkdirSync(preserveDir, { recursive: true });
  } catch (error) {
    return {
      captured: false,
      reason: `preserve dir unavailable: ${message(error)}`,
      paths: [],
    };
  }

  const moved = [];
  for (const rel of paths) {
    const from = join(workspace, rel);
    const to = join(preserveDir, rel);
    try {
      mkdirSync(join(to, '..'), { recursive: true });
      renameSync(from, to);
      moved.push(rel);
    } catch (error) {
      // Re-put whatever moved and let the caller's reinstall own the job.
      for (const done of moved) {
        try {
          mkdirSync(join(workspace, done, '..'), { recursive: true });
          renameSync(join(preserveDir, done), join(workspace, done));
        } catch {
          /* the manifest is absent, so restore will not trust this dir */
        }
      }
      return {
        captured: false,
        reason: `move failed: ${message(error)}`,
        paths: [],
      };
    }
  }

  const manifest = {
    version: MANIFEST_VERSION,
    digest,
    paths: moved,
    browsers: captureBrowserBinding(env),
    workspace: relative(preserveDir, workspace) || '.',
  };
  try {
    writeFileSync(
      join(preserveDir, MANIFEST_NAME),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
  } catch (error) {
    return {
      captured: false,
      reason: `manifest write failed: ${message(error)}`,
      paths: moved,
    };
  }
  return {
    captured: true,
    reason: `preserved ${moved.length} generation(s)`,
    paths: moved,
  };
}

/**
 * @param {{
 *   workspace: string,
 *   preserveDir: string,
 *   expectedDigest: string,
 *   env?: NodeJS.ProcessEnv,
 * }} args
 * @returns {{ restored: boolean, reason: string, paths: string[], browsers: string | null }}
 */
export function restoreGeneration({
  workspace,
  preserveDir,
  expectedDigest,
  env = process.env,
}) {
  const fail = reason => ({
    restored: false,
    reason,
    paths: [],
    browsers: null,
  });
  if (!expectedDigest) return fail('no expected digest');

  let manifest;
  try {
    manifest = JSON.parse(
      readFileSync(join(preserveDir, MANIFEST_NAME), 'utf8')
    );
  } catch (error) {
    return fail(`no usable manifest: ${message(error)}`);
  }
  if (manifest?.version !== MANIFEST_VERSION)
    return fail('manifest version mismatch');
  if (String(manifest.digest ?? '') !== expectedDigest)
    return fail('preserved generation does not match the source head digest');

  const paths = Array.isArray(manifest.paths)
    ? manifest.paths.filter(Boolean)
    : [];
  if (paths.length === 0) return fail('manifest lists no generation');

  for (const rel of paths) {
    if (!isDirectory(join(preserveDir, rel)))
      return fail(`preserved ${rel} is missing or incomplete`);
  }

  const restored = [];
  for (const rel of paths) {
    try {
      rmSync(join(workspace, rel), { recursive: true, force: true });
      mkdirSync(join(workspace, rel, '..'), { recursive: true });
      renameSync(join(preserveDir, rel), join(workspace, rel));
      restored.push(rel);
    } catch (error) {
      return fail(`restore failed for ${rel}: ${message(error)}`);
    }
  }

  // The baked browser path has to still resolve, or Chromium launches fail on
  // a restored generation.
  const recorded = manifest.browsers ?? { path: null, present: false };
  let browsers = null;
  if (recorded.path) {
    if (!isDirectory(recorded.path))
      return fail('recorded Playwright browser path no longer resolves');
    browsers = recorded.path;
  }
  if (env.PLAYWRIGHT_BROWSERS_PATH !== undefined && browsers)
    process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;

  return {
    restored: true,
    reason: `restored ${restored.length} generation(s)`,
    paths: restored,
    browsers,
  };
}

/**
 * Recompute the dependency digest with the same helper the merge step used, so
 * a restored generation is proven against the source head rather than assumed.
 * @param {{ helperPath: string, root: string }} args
 */
export async function verifyDigest({ helperPath, root }) {
  try {
    const helper = await import(pathToFileURL(helperPath).href);
    const digest = helper.dependencyInputDigest(root);
    return typeof digest === 'string' && digest.length > 0 ? digest : null;
  } catch {
    return null;
  }
}

/** @param {string} dir */
function freeBytesAt(dir) {
  try {
    const stats = statfsSync(existsSync(dir) ? dir : join(dir, '..'));
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** @param {unknown} error */
function message(error) {
  return error instanceof Error ? error.message : String(error);
}

function writeOutputs(env, lines) {
  if (!env.GITHUB_OUTPUT) return;
  appendFileSync(env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
}

/**
 * Hosted entry: `SOURCE_PRESERVE_MODE=capture|restore`.
 * Always exits 0; a failed verification is reported as `captured=false` /
 * `restored=false` so the caller's reinstall fallback runs.
 * @param {NodeJS.ProcessEnv} [env]
 */
export async function runSourceGenerationPreserveFromEnv(env = process.env) {
  const mode = String(env.SOURCE_PRESERVE_MODE ?? '').trim();
  const workspace = env.GITHUB_WORKSPACE || process.cwd();
  const preserveDir = String(env.SOURCE_PRESERVE_DIR ?? '').trim();
  if (!preserveDir) {
    writeOutputs(env, [
      'captured=false',
      'restored=false',
      'reason=no preserve dir',
    ]);
    return { captured: false, restored: false, reason: 'no preserve dir' };
  }

  if (mode === 'capture') {
    const result = captureGeneration({
      workspace,
      preserveDir,
      digest: String(env.SOURCE_EXPECTED_DIGEST ?? '').trim(),
      env,
    });
    writeOutputs(env, [
      `captured=${result.captured}`,
      `reason=${result.reason}`,
    ]);
    console.log(
      `[source-generation] capture ${result.captured ? 'ok' : 'skipped'}: ${result.reason}`
    );
    return {
      captured: result.captured,
      restored: false,
      reason: result.reason,
    };
  }

  if (mode !== 'restore') {
    writeOutputs(env, [
      'captured=false',
      'restored=false',
      'reason=unknown mode',
    ]);
    return { captured: false, restored: false, reason: 'unknown mode' };
  }

  const expectedDigest = String(env.SOURCE_EXPECTED_DIGEST ?? '').trim();
  const result = restoreGeneration({
    workspace,
    preserveDir,
    expectedDigest,
    env,
  });
  if (!result.restored) {
    writeOutputs(env, [`restored=false`, `reason=${result.reason}`]);
    console.log(
      `[source-generation] restore skipped: ${result.reason} (reinstall fallback)`
    );
    return { captured: false, restored: false, reason: result.reason };
  }

  const helperPath = String(env.SOURCE_DEPENDENCY_HELPER ?? '').trim();
  if (helperPath) {
    const digest = await verifyDigest({ helperPath, root: workspace });
    if (digest !== expectedDigest) {
      writeOutputs(env, [
        'restored=false',
        `reason=restored digest ${digest ?? 'unreadable'} != ${expectedDigest}`,
      ]);
      console.log(
        '[source-generation] restored tree does not match the source head; reinstall fallback'
      );
      return {
        captured: false,
        restored: false,
        reason: 'restored digest mismatch',
      };
    }
  }

  writeOutputs(env, [
    'restored=true',
    `reason=${result.reason}`,
    `browsers=${result.browsers ?? ''}`,
  ]);
  console.log(`[source-generation] restore ok: ${result.reason}`);
  return { captured: false, restored: true, reason: result.reason };
}

/* c8 ignore start */
if (
  import.meta.url === process.argv[1] ||
  process.argv[1]?.endsWith('source-generation-preserve.mjs')
) {
  // This step must never fail the job: an unexpected error is a fallback, and
  // the caller's reinstall steps only run when nothing was restored.
  try {
    await runSourceGenerationPreserveFromEnv();
  } catch (error) {
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `captured=false\nrestored=false\nreason=unexpected: ${message(error)}\n`,
        'utf8'
      );
    }
    console.log(
      `[source-generation] unexpected error, reinstall fallback: ${message(error)}`
    );
  }
}
/* c8 ignore stop */
