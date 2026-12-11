#!/usr/bin/env node
/**
 * TIM-248 unit 5, sandbox A: run the changed suites the way a CI runner would,
 * so the environment class fails before the push instead of on the first
 * attempt. Opt-in and local by design; see
 * handoffs/JOVI-214/runner-parity-design.md for the accepted rulings.
 *
 *   pnpm preflight:runner-parity [--base origin/main]
 *
 * Never a workflow step: a required check that emulates another environment
 * would redden heads for the emulation's own gaps.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  classifyOutcome,
  createSandboxA,
  DEFAULT_MAX_SUITES,
  DEFAULT_TIMEOUT_MS,
  derivedSuites,
  formatSkippedSelection,
  SANDBOX_A_LABEL,
  sandboxAEnv,
  selectParitySuites,
  summarizeSandboxA,
} from './lib/preflight-parity.mjs';
import { buildAffectedTestPlan } from './run-affected-tests.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');

function argValue(argv, flag, fallback) {
  const index = argv.indexOf(flag);
  return index === -1 ? fallback : argv[index + 1];
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * The head's change set includes uncommitted work, because that is the state a
 * developer is in when they run this before a push: committed, staged,
 * unstaged and untracked files all count.
 */
function changedFiles(base) {
  const run = args =>
    spawnSync('git', args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
  // Compare against the fork point, not the moving base tip: a head that is
  // merely behind main has not changed the files main changed.
  const fork = run(['merge-base', base, 'HEAD']);
  if (fork.status !== 0)
    throw new Error(
      `cannot resolve the fork point against ${base}: ${String(fork.stderr).trim().split('\n')[0]}`
    );
  const forkPoint = fork.stdout.trim();
  const committed = run([
    'diff',
    '--diff-filter=ACDMR',
    '--name-only',
    forkPoint,
  ]);
  if (committed.status !== 0)
    throw new Error(
      `cannot read the changed-file range against ${base}: ${String(committed.stderr).trim().split('\n')[0]}`
    );
  const working = run(['diff', '--diff-filter=ACDMR', '--name-only', 'HEAD']);
  const untracked = run(['ls-files', '--others', '--exclude-standard']);
  return [
    ...new Set(
      `${committed.stdout}\n${working.stdout}\n${untracked.stdout}`
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
    ),
  ];
}

function resolvePlanFiles(files) {
  // The affected plan is the same selection CI would run for this head, so the
  // parity run covers what the head will actually execute.
  const plan = buildAffectedTestPlan(files);
  return {
    plan,
    files: [
      ...plan.selectedTests,
      ...plan.rootVitestTests,
      ...plan.scriptVitestTests,
      ...plan.pythonTests,
      ...plan.pythonUnittestTests,
    ],
  };
}

function runSuite(row, env, timeoutMs) {
  const started = Date.now();
  const result = spawnSync(row.command, row.args, {
    cwd: row.cwd ? join(REPO_ROOT, row.cwd) : REPO_ROOT,
    env: /** @type {NodeJS.ProcessEnv} */ (env),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const errorCode = /** @type {{ code?: string }} */ (result.error)?.code;
  const timedOut = errorCode === 'ETIMEDOUT' || result.signal === 'SIGTERM';
  const verdict = classifyOutcome({
    code: result.status,
    output,
    timedOut,
    timeoutMs,
  });
  return { file: row.file, ...verdict, ms: Date.now() - started };
}

/** A script that shadows the host's git is a wrapper, not the binary suites meant. */
function isWrapperScript(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(2);
    readSync(handle, head, 0, 2, 0);
    return head.toString('latin1') === '#!';
  } finally {
    closeSync(handle);
  }
}

function main(argv) {
  const base = argValue(argv, '--base', 'origin/main');
  const maxSuites = positiveInt(
    process.env.PREFLIGHT_PARITY_MAX_SUITES,
    DEFAULT_MAX_SUITES
  );
  const timeoutMs = positiveInt(
    process.env.PREFLIGHT_PARITY_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS
  );

  const files = changedFiles(base);
  const { plan, files: planned } = resolvePlanFiles(files);
  const derived = derivedSuites(files, file =>
    existsSync(join(REPO_ROOT, file))
  );
  // A plan that fell back to the whole suite is not a bounded selection. Rather
  // than skip the run, fall back to the suites this head actually touches and
  // say so: the run stays bounded and never claims to cover the full suite.
  if (plan.mode === 'full')
    console.log(
      `runner-parity: ${SANDBOX_A_LABEL} affected plan fell back to the full suite (${plan.fallbackReason ?? 'unspecified'}); running the suites this head touches`
    );
  const candidates = [...(plan.mode === 'full' ? [] : planned), ...derived];
  const { selected, skipped } = selectParitySuites(candidates, {
    readFile: file => readFileSync(join(REPO_ROOT, file), 'utf8'),
    maxSuites,
  });

  const root = mkdtempSync(join(tmpdir(), 'runner-parity-'));
  const setupStarted = Date.now();
  const sandbox = createSandboxA(root, {
    mkdirSync,
    chmodSync,
    writeFileSync,
    existsSync,
    isWrapper: isWrapperScript,
  });
  const env = sandboxAEnv(process.env, sandbox);
  const setupMs = Date.now() - setupStarted;

  const started = Date.now();
  const rows = selected.map(row => runSuite(row, env, timeoutMs));
  const runMs = Date.now() - started;
  rmSync(root, { recursive: true, force: true });

  if (selected.length > 0)
    console.log(
      `runner-parity: ${SANDBOX_A_LABEL} selected ${selected.map(row => row.file).join(', ')}`
    );
  else if (plan.mode === 'none')
    console.log(
      `runner-parity: ${SANDBOX_A_LABEL} no suite this head touches needs a runner-shaped environment`
    );
  for (const line of formatSkippedSelection(skipped)) console.log(line);
  const summary = summarizeSandboxA(rows);
  for (const line of summary.lines) console.log(line);
  console.log(
    `runner-parity: ${SANDBOX_A_LABEL} setup ${setupMs} ms, suites ${runMs} ms, total ${Date.now() - started + setupMs} ms`
  );
  return summary.exitCode;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`runner-parity: ${String(error.message).split('\n')[0]}`);
  process.exitCode = 1;
}
