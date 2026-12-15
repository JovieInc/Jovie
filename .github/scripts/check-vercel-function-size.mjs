#!/usr/bin/env node
/**
 * Vercel rejects a serverless function whose uncompressed files reach 250 MB,
 * and the rejection only shows up as `status ● Error` on the built deployment.
 * A PR that pushes one function over the limit therefore looks green in CI and
 * then freezes production promotion (JOV-7973). Measure every function in the
 * `vercel build` artifact before `vercel deploy` and fail closed.
 *
 * Usage:
 *   node .github/scripts/check-vercel-function-size.mjs [--root <dir>]
 *     [--limit-mb <n>] [--require] [--json]
 *
 * `--require` turns "no functions in the artifact" into a failure so a
 * mis-wired job cannot pass by finding nothing to measure.
 */
import {
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Vercel's uncompressed per-function ceiling for Node.js functions. */
export const VERCEL_FUNCTION_LIMIT_MB = 250;
const BYTES_PER_MB = 1024 * 1024;

function isInside(parent, child) {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..');
}

function walk(directory) {
  const entries = [];
  let names;
  try {
    names = readdirSync(directory).sort();
  } catch {
    return entries;
  }
  for (const name of names) {
    const path = resolve(directory, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      entries.push(...walk(path));
      continue;
    }
    entries.push(path);
  }
  return entries;
}

function realFileSize(path) {
  let stat;
  try {
    stat = statSync(realpathSync(path));
  } catch {
    return null;
  }
  return stat.isFile() ? stat.size : null;
}

function readFunctionConfigs(functionsRoot) {
  const configs = [];
  for (const path of walk(functionsRoot)) {
    if (!path.endsWith(`${sep}.vc-config.json`)) continue;
    let config;
    try {
      config = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw new Error(`Unreadable function config ${path}: ${error.message}`);
    }
    configs.push({ config, directory: dirname(path) });
  }
  return configs;
}

function nameFor(functionsRoot, directory) {
  const relativePath = relative(functionsRoot, directory).split(sep).join('/');
  return relativePath.endsWith('.func')
    ? relativePath.slice(0, -'.func'.length)
    : relativePath;
}

/**
 * Measure every function in a Vercel Build Output API artifact.
 *
 * A function's package is the union of the files staged inside its `.func`
 * directory and the files its config maps through `filePathMap` (project
 * relative); a file reachable both ways counts once, which is how Vercel
 * counts it. A file a function reaches outside the project (`../..`) would not
 * upload at all, so it fails the whole artifact rather than under-report.
 */
export function measureFunctions(outputRoot) {
  const output = resolve(outputRoot);
  let outputStat;
  try {
    outputStat = lstatSync(output);
  } catch {
    return { functionsRoot: resolve(output, 'functions'), functions: [] };
  }
  if (!outputStat.isDirectory()) {
    throw new Error('Vercel build output is not a directory');
  }
  const projectRoot = realpathSync(resolve(output, '..', '..'));
  const functionsRoot = resolve(output, 'functions');
  let functionsStat;
  try {
    functionsStat = lstatSync(functionsRoot);
  } catch {
    return { functionsRoot, functions: [] };
  }
  if (!functionsStat.isDirectory()) {
    throw new Error(`Function artifact root is not a directory: functions`);
  }

  const functions = readFunctionConfigs(functionsRoot).map(
    ({ config, directory }) => {
      const files = new Map();
      const add = path => {
        const real = realpathSync(path);
        if (!isInside(projectRoot, real)) {
          throw new Error(
            `Function trace escapes the project: ${relative(projectRoot, real)}`
          );
        }
        if (files.has(real)) return;
        const size = realFileSize(real);
        if (size === null) return;
        files.set(real, { size });
      };

      for (const path of walk(directory)) {
        if (path.endsWith(`${sep}.vc-config.json`)) continue;
        add(path);
      }
      const map = config?.filePathMap;
      if (map && typeof map === 'object') {
        for (const value of Object.values(map)) {
          const traced = resolve(projectRoot, String(value));
          try {
            lstatSync(traced);
          } catch {
            continue;
          }
          add(traced);
        }
      }

      const bytes = [...files.values()].reduce(
        (total, file) => total + file.size,
        0
      );
      return {
        name: nameFor(functionsRoot, directory),
        bytes,
        mb: bytes / BYTES_PER_MB,
        files: [...files.entries()].map(([path, file]) => ({
          path: relative(projectRoot, path).split(sep).join('/'),
          bytes: file.size,
        })),
      };
    }
  );

  functions.sort((a, b) => b.bytes - a.bytes);
  return { functionsRoot, functions };
}

function formatMb(bytes) {
  return `${(bytes / BYTES_PER_MB).toFixed(2)} MB`;
}

/** Largest directories a function carries, for a readable diagnosis line. */
export function largestDependencyGroups(file, groups = 5) {
  const totals = new Map();
  for (const entry of file.files) {
    const parts = entry.path.split('/');
    const key = parts.length > 1 ? parts.slice(0, 2).join('/') : parts[0];
    totals.set(key, (totals.get(key) ?? 0) + entry.bytes);
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, groups)
    .map(([group, bytes]) => ({ group, bytes }));
}

export function evaluateFunctions(
  functions,
  { limitMb = VERCEL_FUNCTION_LIMIT_MB } = {}
) {
  const limitBytes = limitMb * BYTES_PER_MB;
  const offenders = functions.filter(file => file.bytes >= limitBytes);
  return { limitBytes, offenders };
}

function parseArgs(argv) {
  const options = {
    root: process.env.GITHUB_WORKSPACE
      ? resolve(process.env.GITHUB_WORKSPACE)
      : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'),
    limitMb: VERCEL_FUNCTION_LIMIT_MB,
    require: false,
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--root') options.root = resolve(argv[++index] ?? '');
    else if (arg === '--limit-mb') options.limitMb = Number(argv[++index]);
    else if (arg === '--require') options.require = true;
    else if (arg === '--json') options.json = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isFinite(options.limitMb) || options.limitMb <= 0) {
    throw new Error('--limit-mb must be a positive number');
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`::error::${error.message}`);
    return 2;
  }

  const outputRoot = resolve(options.root, '.vercel/output');
  let measured;
  try {
    measured = measureFunctions(outputRoot);
  } catch (error) {
    console.error(
      `::error::Vercel function size check errored: ${error.message}`
    );
    return 2;
  }

  if (measured.functions.length === 0) {
    const message = `No serverless functions found in ${relative(process.cwd(), measured.functionsRoot) || measured.functionsRoot}`;
    if (options.require) {
      console.error(
        `::error::${message}; nothing was measured, so the guard fails closed.`
      );
      return 1;
    }
    console.log(`${message}; skipping (no --require).`);
    return 0;
  }

  const { limitBytes, offenders } = evaluateFunctions(measured.functions, {
    limitMb: options.limitMb,
  });
  const report = {
    outputRoot: relative(options.root, outputRoot) || '.',
    limitMb: options.limitMb,
    functions: measured.functions.map(file => ({
      name: file.name,
      mb: Number(file.mb.toFixed(2)),
    })),
    offenders: offenders.map(file => ({
      name: file.name,
      mb: Number(file.mb.toFixed(2)),
      largest: largestDependencyGroups(file),
    })),
  };

  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(
      `Vercel serverless functions (limit ${options.limitMb} MB each):`
    );
    for (const file of measured.functions.slice(0, 15)) {
      console.log(`  ${file.name.padEnd(48)} ${formatMb(file.bytes)}`);
    }
    if (measured.functions.length > 15) {
      console.log(`  … ${measured.functions.length - 15} more`);
    }
  }

  if (offenders.length === 0) {
    if (!options.json) {
      console.log(
        `All ${measured.functions.length} functions are under ${options.limitMb} MB.`
      );
    }
    return 0;
  }

  for (const file of offenders) {
    console.error(
      `::error::Serverless function ${file.name} is ${formatMb(file.bytes)}, at or over Vercel's ${formatMb(limitBytes)} limit.`
    );
    for (const group of largestDependencyGroups(file)) {
      console.error(`  ${group.group.padEnd(48)} ${formatMb(group.bytes)}`);
    }
  }
  return 1;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = main(process.argv.slice(2));
}
