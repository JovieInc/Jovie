#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/formal/models/baseline.json","semantic":"exact-match","reason":"Not migrated: paid-down debt and dead probes fail on purpose so a fixed bug gets recorded; the guard is PR-only, so merge groups never run it."}
/**
 * Formal-model ratchet (JOV-17550, JOV-17551).
 *
 * Runs every case in scripts/formal/models/baseline.json through the TLA-ts model
 * checker and compares the result with the recorded expectation:
 * - pass case that now violates: a new violation, the check fails.
 * - debt case that now passes: the debt was paid down, flip it to pass.
 * - probe case that now passes: the model lost its ability to find the bug.
 * Any other outcome, such as a checker crash, also fails. Nothing is skipped.
 *
 * The checker is pinned in the baseline ("tool") and installed once per run
 * into a private temp prefix before any case starts, so it is not a workspace
 * dependency and parallel cases never race on a shared npx cache (a half-built
 * npx cache crashed cases with "Cannot find module .../tla/dist/cli.js"). Set
 * TLA_CLI to a local cli.js to reuse an installed copy.
 *
 * `--changed` (the formal-models source guard on PRs) runs only the models
 * whose model file or mirrored app sources ("models".<file>.sources) changed,
 * so a billing PR checks the billing models and nothing else. A change to the
 * runner or the baseline runs every model. Cases run in parallel.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { changedFiles } from '../lib/ci-fast-lane-shard.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const FORMAL_DIR = join(REPO_ROOT, 'scripts/formal/models');
export const RUNNER_FILES = Object.freeze([
  'scripts/formal/run-models.mjs',
  'scripts/formal/models/baseline.json',
]);
const CASE_TIMEOUT_MS = 5 * 60 * 1000;

/** Replace `const NAME = value;` lines; every named constant must exist. */
export function applyConstants(source, constants) {
  let out = source;
  for (const [name, value] of Object.entries(constants)) {
    const pattern = new RegExp(`^const ${name} = [^;\\n]+;`, 'mu');
    if (!pattern.test(out)) {
      throw new Error(`constant ${name} not found in model`);
    }
    out = out.replace(pattern, `const ${name} = ${JSON.stringify(value)};`);
  }
  return out;
}

/** Read the checker's output into pass, violation or error. */
export function parseResult(output, exitCode) {
  const violated = /Invariant (\w+) is violated/u.exec(output);
  if (violated) return { outcome: 'violation', invariant: violated[1] };
  if (exitCode === 0 && /No error has been found/u.test(output)) {
    return { outcome: 'pass' };
  }
  return { outcome: 'error' };
}

/** Compare a result with its baseline case; returns null when it matches. */
export function compare(testCase, result) {
  if (result.outcome === 'error') return 'the checker did not finish';
  if (testCase.expect === 'pass') {
    return result.outcome === 'pass'
      ? null
      : `new violation of ${result.invariant}`;
  }
  if (result.outcome === 'violation') {
    return result.invariant === testCase.invariant
      ? null
      : `expected ${testCase.invariant} to fail, but ${result.invariant} failed`;
  }
  if (testCase.kind === 'debt') {
    return `debt paid down${testCase.issue ? ` (${testCase.issue})` : ''}: set "expect": "pass" for ${testCase.id} in baseline.json`;
  }
  return `probe no longer finds the ${testCase.invariant} violation`;
}

/** The npm package name in a pinned spec such as `tla@0.0.22` or `@scope/x@1`. */
export function checkerPackageName(tool) {
  const at = tool.lastIndexOf('@');
  return at > 0 ? tool.slice(0, at) : tool;
}

/**
 * Resolve the checker once, before cases run in parallel. Installs the pinned
 * spec into `installDir` with one npm call; an install failure throws so the
 * run fails loudly instead of every case crashing.
 *
 * @param {string} tool
 * @param {string} installDir
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   run?: (command: string, args: string[], options?: object) => {
 *     status: number | null,
 *     error?: Error,
 *     stderr?: string | Buffer,
 *   },
 * }} [options]
 */
export function resolveChecker(
  tool,
  installDir,
  { env = process.env, run = spawnSync } = {}
) {
  if (env.TLA_CLI) {
    return { command: process.execPath, args: [env.TLA_CLI] };
  }
  const installed = run(
    'npm',
    [
      'install',
      '--no-save',
      '--no-package-lock',
      '--no-audit',
      '--no-fund',
      '--prefix',
      installDir,
      tool,
    ],
    { encoding: 'utf8' }
  );
  if (installed.error || installed.status !== 0) {
    throw new Error(
      `could not install the formal checker ${tool}: ${
        installed.error?.message ??
        installed.stderr ??
        `exit ${installed.status}`
      }`
    );
  }
  return {
    command: process.execPath,
    args: [
      join(installDir, 'node_modules', checkerPackageName(tool), 'dist/cli.js'),
    ],
  };
}

function runCase(testCase, checker, workDir) {
  const source = readFileSync(join(FORMAL_DIR, testCase.model), 'utf8');
  const file = `${testCase.id}.tla.ts`;
  writeFileSync(
    join(workDir, file),
    applyConstants(source, testCase.constants ?? {})
  );
  const { command, args } = checker;
  const started = Date.now();
  return new Promise(done => {
    const child = spawn(command, [...args, file], { cwd: workDir });
    let output = '';
    const keep = chunk => {
      output = `${output}${chunk}`.slice(-1024 * 1024);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill('SIGKILL'), CASE_TIMEOUT_MS);
    child.on('close', status => {
      clearTimeout(timer);
      done({
        ...parseResult(output, status),
        seconds: (Date.now() - started) / 1000,
        output,
      });
    });
    child.on('error', error => {
      keep(String(error));
    });
  });
}

/** Problems with the model-to-source map itself; empty when it is sound. */
export function mapProblems(baseline, modelFiles, exists = existsSync) {
  const problems = [];
  const models = baseline.models ?? {};
  for (const file of modelFiles) {
    const entry = models[file];
    if (!entry) {
      problems.push(`${file} has no "models" entry in baseline.json`);
      continue;
    }
    if (!Array.isArray(entry.sources) || entry.sources.length === 0) {
      problems.push(`${file} must list the app sources it mirrors`);
      continue;
    }
    for (const source of entry.sources) {
      if (!exists(join(REPO_ROOT, source))) {
        problems.push(
          `${file} mirrors ${source}, which no longer exists: point it at the moved code`
        );
      }
    }
    if (!baseline.cases.some(testCase => testCase.model === file)) {
      problems.push(`${file} has no cases`);
    }
  }
  for (const file of Object.keys(models)) {
    if (!modelFiles.includes(file)) problems.push(`${file} does not exist`);
  }
  for (const testCase of baseline.cases) {
    if (!models[testCase.model]) {
      problems.push(`${testCase.id} names unknown model ${testCase.model}`);
    }
  }
  return problems;
}

/**
 * Models touched by a list of changed repo paths, or every model when the
 * runner or baseline changed or the diff could not be read.
 */
export function selectModels(baseline, changed) {
  const all = Object.keys(baseline.models ?? {});
  if (changed === null) return all;
  if (changed.some(file => RUNNER_FILES.includes(file))) return all;
  return all.filter(model => {
    const watched = [
      `scripts/formal/models/${model}`,
      ...baseline.models[model].sources,
    ];
    return changed.some(file =>
      watched.some(path =>
        path.endsWith('/') ? file.startsWith(path) : file === path
      )
    );
  });
}

export function readBaseline() {
  return JSON.parse(readFileSync(join(FORMAL_DIR, 'baseline.json'), 'utf8'));
}

export function modelFilesOnDisk() {
  return readdirSync(FORMAL_DIR)
    .filter(file => file.endsWith('.tla.ts'))
    .sort();
}

async function runPool(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  const lanes = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await work(items[index]);
      }
    }
  );
  await Promise.all(lanes);
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const baseline = readBaseline();
  const structural = mapProblems(baseline, modelFilesOnDisk());
  if (structural.length > 0) {
    console.error(`Formal-model map is broken:\n- ${structural.join('\n- ')}`);
    return 1;
  }
  const scoped = argv.includes('--changed');
  const models = selectModels(baseline, scoped ? changedFiles() : null);
  const cases = baseline.cases.filter(testCase =>
    models.includes(testCase.model)
  );
  if (cases.length === 0) {
    console.log('Formal-model ratchet: no model or mirrored source changed.');
    return 0;
  }
  if (scoped) console.log(`Changed models: ${models.join(', ')}`);
  const workDir = mkdtempSync(join(tmpdir(), 'jovie-formal-'));
  const failures = [];
  const limit =
    Number(process.env.FORMAL_JOBS) || Math.max(1, availableParallelism() - 1);
  try {
    let checker;
    try {
      checker = resolveChecker(baseline.tool, join(workDir, 'checker'));
    } catch (error) {
      console.error(`Formal-model ratchet: ${error.message}`);
      return 1;
    }
    const results = await runPool(cases, limit, testCase =>
      runCase(testCase, checker, workDir)
    );
    cases.forEach((testCase, index) => {
      const result = results[index];
      const problem = compare(testCase, result);
      const label =
        result.outcome === 'violation'
          ? `violation ${result.invariant}`
          : result.outcome;
      console.log(
        `${problem ? 'FAIL' : 'ok  '}  ${testCase.id}: ${label} (${result.seconds.toFixed(1)}s)`
      );
      if (problem) {
        failures.push(`${testCase.id}: ${problem}`);
        if (result.outcome === 'error') console.log(result.output.slice(-4000));
      }
    });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  if (failures.length > 0) {
    console.error(`\nFormal-model ratchet failed:\n- ${failures.join('\n- ')}`);
    return 1;
  }
  console.log(
    `\nFormal-model ratchet: ${cases.length} cases match the baseline.`
  );
  return 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main();
}
