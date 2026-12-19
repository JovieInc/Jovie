/**
 * Native TypeScript checker for CI typecheck lanes (JOV-17652).
 *
 * TypeScript 7 is Microsoft's Go port of tsc: the same checker and the same
 * diagnostics, about ten times faster than the JS compiler. Typecheck lanes
 * run it directly. Tools that load the compiler API (Next, typescript-eslint,
 * knip, ts-morph) keep importing the root `typescript` 6.x package.
 *
 * Only the per-platform binary package is installed, as a root optional
 * dependency, so no second `tsc` bin competes with TypeScript 6 in
 * node_modules/.bin. scripts/native-tsc-parity.contract.test.mjs proves
 * both compilers report identical diagnostics on deliberate type errors.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NATIVE_TSC_VERSION = '7.1.2';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** @param {string} [platform] @param {string} [arch] */
export function nativeTscPackageName(
  platform = process.platform,
  arch = process.arch
) {
  return `@typescript/typescript-${platform}-${arch}`;
}

/**
 * @param {{ root?: string, platform?: string, arch?: string }} [options]
 * @returns {{ executable: string, error: null } | { executable: null, error: string }}
 */
export function resolveNativeTsc({
  root = REPO_ROOT,
  platform = process.platform,
  arch = process.arch,
} = {}) {
  const name = nativeTscPackageName(platform, arch);
  const remediation =
    'Remediation: run `pnpm install` at the repo root (the native TypeScript binary is a root optionalDependency).';
  let manifestPath;
  try {
    manifestPath = createRequire(resolve(root, 'package.json')).resolve(
      `${name}/package.json`
    );
  } catch {
    return {
      executable: null,
      error: `Cannot find ${name}; native TypeScript has no binary for ${platform}-${arch} in this install.\n${remediation}`,
    };
  }
  const { version } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (version !== NATIVE_TSC_VERSION) {
    return {
      executable: null,
      error: `${name} is ${version}; CI pins native TypeScript ${NATIVE_TSC_VERSION}.\n${remediation}`,
    };
  }
  const executable = resolve(
    dirname(manifestPath),
    'lib',
    platform === 'win32' ? 'tsc.exe' : 'tsc'
  );
  if (!existsSync(executable)) {
    return {
      executable: null,
      error: `Missing native tsc binary: ${executable}`,
    };
  }
  return { executable, error: null };
}

/**
 * Runs one tsc project with plain diagnostics: the native checker by default,
 * or the JS compiler at `tscEntrypoint`.
 */
export function runTscProject({
  tsconfig,
  extraArgs = [],
  env = process.env,
  prefix = 'scripts-typecheck',
  tscEntrypoint = undefined,
}) {
  /** @type {[string, string[]]} */
  let command;
  if (tscEntrypoint) {
    if (!existsSync(tscEntrypoint)) {
      return {
        status: 1,
        output:
          `[${prefix}] Cannot find ${tscEntrypoint}.\n` +
          'Remediation: run `pnpm install` at the repo root (typescript is a root devDependency).\n',
      };
    }
    command = [process.execPath, [tscEntrypoint]];
  } else {
    const native = resolveNativeTsc();
    if (native.error)
      return { status: 1, output: `[${prefix}] ${native.error}\n` };
    command = [native.executable, []];
  }
  const [file, prefixArgs] = command;
  const result = spawnSync(
    file,
    [...prefixArgs, '-p', tsconfig, '--pretty', 'false', ...extraArgs],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env,
      maxBuffer: 50 * 1024 * 1024,
    }
  );
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error) {
    return { status: 1, output: `${output}${result.error.message}\n` };
  }
  return { status: result.status ?? 1, signal: result.signal, output };
}
