#!/usr/bin/env node
// Typecheck compiler dispatcher (JOV-8258, JOV-17652).
//
// Every package `typecheck` script calls this instead of bare `tsc`, so one
// switch picks the checker for the whole graph:
//
//   JOVIE_TYPECHECK_COMPILER unset or `native` (the default)
//     tsrs, the Rust port of TypeScript 7 pinned in the root devDependencies.
//     JOVIE_NATIVE_TSC may name another absolute binary (the CI parity
//     sentinel uses Microsoft's TypeScript 7 there). It fails closed: a
//     missing or non-executable binary is an error, never a silent fallback.
//   JOVIE_TYPECHECK_COMPILER=typescript
//     TypeScript 6 from node_modules, which compiler API consumers (Next.js,
//     ESLint, Vitest) keep using.
//
// Native runs are always cold (`--incremental false` unless the project is
// composite): a TypeScript 6 buildinfo restored from cache must never steer a
// different compiler, and a cold native check is already faster than a warm
// TypeScript 6 one. The native binary gets a minimal environment so CI tokens
// in the job environment never reach it.
import { spawnSync } from 'node:child_process';
import fs, { accessSync, constants, existsSync, readFileSync } from 'node:fs';
import module from 'node:module';
import path, { dirname, isAbsolute, resolve } from 'node:path';
import process from 'node:process';
import url, { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const COMPILER_ENV = 'JOVIE_TYPECHECK_COMPILER';
/** Entrypoint for runTscProject callers that should use the dispatcher. */
export const TYPECHECK_COMPILER_ENTRYPOINT = fileURLToPath(import.meta.url);
export const NATIVE_BINARY_ENV = 'JOVIE_NATIVE_TSC';
const PASSTHROUGH_ENV = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TZ',
  'CI',
];

export function selectedCompiler(env = process.env) {
  const value = (env[COMPILER_ENV] ?? '').trim();
  if (value === '' || value === 'native') return 'native';
  if (value === 'typescript') return 'typescript';
  throw new Error(
    `${COMPILER_ENV}=${value} is not supported; use "typescript" or "native".`
  );
}

function projectPath(args, cwd) {
  const index = args.findIndex(arg => arg === '-p' || arg === '--project');
  const project = index >= 0 ? args[index + 1] : 'tsconfig.json';
  const path = resolve(cwd, project);
  return path.endsWith('.json') ? path : resolve(path, 'tsconfig.json');
}

/** Strips tsconfig comments and trailing commas outside string literals. */
export function stripJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') {
        end += text[end] === '\\' ? 2 : 1;
      }
      out += text.slice(i, end + 1);
      i = end;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function readJsonc(path) {
  return JSON.parse(stripJsonc(readFileSync(path, 'utf8')));
}

/** True when the project (or a config it extends) sets composite. */
export function isComposite(configPath, seen = new Set()) {
  if (seen.has(configPath) || !existsSync(configPath)) return false;
  seen.add(configPath);
  let config;
  try {
    config = readJsonc(configPath);
  } catch {
    return false;
  }
  if (config?.compilerOptions?.composite !== undefined) {
    return config.compilerOptions.composite === true;
  }
  const parents = [config?.extends ?? []].flat();
  return parents.some(parent => {
    if (typeof parent !== 'string' || !parent.startsWith('.')) return false;
    const base = resolve(dirname(configPath), parent);
    return isComposite(base.endsWith('.json') ? base : `${base}.json`, seen);
  });
}

/** Native arguments: drop incremental state flags and force a cold check. */
export function nativeArgs(args, { composite = false } = {}) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--tsBuildInfoFile' || arg === '--incremental') {
      if (args[i + 1] === 'true' || args[i + 1] === 'false') i += 1;
      else if (arg === '--tsBuildInfoFile') i += 1;
      continue;
    }
    if (
      arg.startsWith('--tsBuildInfoFile=') ||
      arg.startsWith('--incremental=')
    ) {
      continue;
    }
    out.push(arg);
  }
  return composite ? out : [...out, '--incremental', 'false'];
}

/**
 * Native flags for a repeatable work count (JOV-17914). The checker splits
 * files between parallel workers, each of which redoes shared types, so the
 * default count moves by about 20% when an unrelated edit reorders the files.
 * One worker counts every type once. `--composite false` drops the restored
 * buildinfo of a composite project, whose warm count would be 0.
 */
export const WORK_COUNT_ARGS = Object.freeze([
  '--extendedDiagnostics',
  '--checkers',
  '1',
  '--composite',
  'false',
]);

export function nativeEnvironment(env = process.env) {
  return Object.fromEntries(
    PASSTHROUGH_ENV.filter(name => env[name] !== undefined).map(name => [
      name,
      env[name],
    ])
  );
}

async function pinnedNativeBinary() {
  const getExePath = (
    await import(
      pathToFileURL(resolve(ROOT, 'node_modules/tsrs/lib/getExePath.js')).href
    )
  ).default;
  return getExePath({ fs, module, path, url });
}

export async function resolveNativeBinary(env = process.env) {
  const configured = env[NATIVE_BINARY_ENV];
  if (configured !== undefined && !isAbsolute(configured)) {
    throw new Error(`${NATIVE_BINARY_ENV} must be an absolute path.`);
  }
  let binary = configured;
  if (!binary) {
    try {
      binary = await pinnedNativeBinary();
    } catch (error) {
      throw new Error(
        `Cannot find the pinned native checker (tsrs): ${error.message}\n` +
          'Remediation: run `pnpm install` at the repo root, or set JOVIE_TYPECHECK_COMPILER=typescript to use TypeScript 6.'
      );
    }
  }
  try {
    accessSync(binary, constants.X_OK);
  } catch {
    throw new Error(
      `${NATIVE_BINARY_ENV}=${binary} is not an executable file.`
    );
  }
  return binary;
}

/**
 * Drops the `--` that pnpm forwards from `pnpm run typecheck -- <flags>`.
 * Neither compiler accepts it.
 */
function withoutSeparators(args) {
  return args.filter(arg => arg !== '--');
}

export async function compilerCommand(
  forwardedArgs,
  { env = process.env, cwd = process.cwd() } = {}
) {
  const args = withoutSeparators(forwardedArgs);
  if (selectedCompiler(env) === 'native') {
    const composite =
      args[args.indexOf('--composite') + 1] !== 'false' &&
      isComposite(projectPath(args, cwd));
    return {
      command: await resolveNativeBinary(env),
      args: nativeArgs(args, { composite }),
      env: nativeEnvironment(env),
    };
  }
  // TypeScript 6 has one checker and rejects the flag that asks for it.
  const checkers = args.indexOf('--checkers');
  if (checkers >= 0) args.splice(checkers, 2);
  return {
    command: process.execPath,
    args: [resolve(ROOT, 'node_modules/typescript/bin/tsc'), ...args],
    env,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  let plan;
  try {
    plan = await compilerCommand(process.argv.slice(2));
  } catch (error) {
    console.error(`[typecheck-compiler] ${error.message}`);
    process.exit(1);
  }
  const result = spawnSync(plan.command, plan.args, {
    stdio: 'inherit',
    env: plan.env,
  });
  if (result.error) {
    console.error(`[typecheck-compiler] ${result.error.message}`);
    process.exit(1);
  }
  if (result.signal) process.kill(process.pid, result.signal);
  process.exit(result.status ?? 1);
}
