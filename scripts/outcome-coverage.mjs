#!/usr/bin/env node
/**
 * Outcome coverage guard CLI (JOV-14474). Policy lives in
 * scripts/lib/outcome-coverage-policy.mjs.
 *
 * Usage: node scripts/outcome-coverage.mjs [--check] [--json] [--require-base] [--base <ref>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest } from './artist-launch-contract.mjs';
import {
  CHAT_TOOLS_PATH,
  compareWithBase,
  gapTouches,
  parseChatToolIds,
  REGISTRY_PATH,
  requiredEntryPoints,
  summarize,
  validateRegistry,
} from './lib/outcome-coverage-policy.mjs';
import {
  compareResults,
  missingResults,
  staleSwitches,
  validateResults,
} from './lib/outcome-results.mjs';
import { readDeclaredFlags } from './lib/release-flags.mjs';

export {
  CHAT_TOOLS_PATH,
  compareWithBase,
  gapTouches,
  hasExport,
  INVENTORY_PATH,
  parseChatToolIds,
  REGISTRY_PATH,
  RUN_KINDS,
  requiredEntryPoints,
  SCHEMA,
  summarize,
  validateRegistry,
} from './lib/outcome-coverage-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @typedef {{ sha: string, mergeBase: boolean }} ResolvedBase */

/** @param {string[]} args */
function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * @param {string | undefined} explicit
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {ResolvedBase | null}
 */
function resolveBase(explicit, env = process.env) {
  const ref =
    explicit ??
    env.OUTCOME_COVERAGE_BASE ??
    `origin/${env.GITHUB_BASE_REF || 'main'}`;
  const mergeBase = git(['merge-base', ref, 'HEAD']);
  if (mergeBase) return { sha: mergeBase, mergeBase: true };
  const tip = git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return tip ? { sha: tip, mergeBase: false } : null;
}

/**
 * @param {ResolvedBase | null} base
 * @param {string} file
 */
function readAtBase(base, file) {
  if (!base) return null;
  const text = git(['show', `${base.sha}:${file}`]);
  if (!text) return null;
  return JSON.parse(text);
}

/** @param {string} file */
function readRepoFile(file) {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
}

/**
 * @param {string | null} raw
 * @param {string} label
 */
function parseJsonInput(raw, label) {
  if (raw === null) return { value: null, error: `${label} is missing` };
  try {
    return { value: JSON.parse(raw), error: null };
  } catch (error) {
    return {
      value: null,
      error: `${label} is invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * @typedef {{
 *   readFile?: (file: string) => string | null,
 *   resolveBaseFn?: (explicit: string | undefined) => ResolvedBase | null,
 *   readAtBaseFn?: (base: ResolvedBase | null, file: string) => unknown,
 *   changedFilesFn?: (base: ResolvedBase | null) => string[],
 *   buildManifestFn?: (
 *     root: string
 *   ) => Parameters<typeof requiredEntryPoints>[0],
 *   switchesFn?: () => ReturnType<typeof readDeclaredFlags>,
 *   env?: NodeJS.ProcessEnv,
 *   log?: (line: string) => void,
 *   warn?: (line: string) => void,
 *   error?: (line: string) => void,
 * }} MainDeps
 */

/** @param {string[]} [argv] @param {MainDeps} [deps] */
export function main(argv = process.argv.slice(2), deps = {}) {
  const readFile = deps.readFile ?? readRepoFile;
  const env = deps.env ?? process.env;
  const log = deps.log ?? console.log;
  const warn = deps.warn ?? console.warn;
  const logError = deps.error ?? console.error;
  const resolveBaseFn =
    deps.resolveBaseFn ?? (explicit => resolveBase(explicit, env));
  const readAtBaseFn = deps.readAtBaseFn ?? readAtBase;
  const changedFilesFn =
    deps.changedFilesFn ??
    (base =>
      base?.mergeBase
        ? (git(['diff', '--name-only', `${base.sha}...HEAD`]) ?? '')
            .split('\n')
            .filter(Boolean)
        : []);

  const json = argv.includes('--json');
  const requireBase = argv.includes('--require-base') || env.CI === 'true';
  const baseIndex = argv.indexOf('--base');
  const baseRef = baseIndex >= 0 ? argv[baseIndex + 1] : undefined;

  const parsedRegistry = parseJsonInput(readFile(REGISTRY_PATH), REGISTRY_PATH);
  if (parsedRegistry.error || !parsedRegistry.value) {
    logError(
      `outcome-coverage: ${parsedRegistry.error ?? `${REGISTRY_PATH} is missing`}`
    );
    return 1;
  }
  const registry = parsedRegistry.value;

  const chatToolsSource = readFile(CHAT_TOOLS_PATH);
  if (chatToolsSource === null) {
    logError(`outcome-coverage: ${CHAT_TOOLS_PATH} is missing`);
    return 1;
  }

  let chatTools;
  try {
    chatTools = parseChatToolIds(chatToolsSource);
  } catch (error) {
    logError(
      `outcome-coverage: ${error instanceof Error ? error.message : String(error)}`
    );
    return 1;
  }

  const inventorySource = deps.buildManifestFn ?? (root => buildManifest(root));
  const context = {
    chatTools,
    required: requiredEntryPoints(inventorySource(ROOT)),
    readFile,
  };
  const switches = (
    deps.switchesFn ??
    (() =>
      readDeclaredFlags(file => readFileSync(path.join(ROOT, file), 'utf8')))
  )();
  const base = resolveBaseFn(baseRef);
  const baseRegistry = readAtBaseFn(base, REGISTRY_PATH);
  const changed = changedFilesFn(base);
  const errors = [
    ...validateRegistry(registry, context),
    ...compareWithBase(baseRegistry, registry),
    ...gapTouches(registry, changed),
    ...validateResults(registry, { readFile, switches }),
    ...compareResults(baseRegistry, registry),
  ];
  const warnings = staleSwitches(registry, switches).map(
    name => `switch ${name} is on or gone: drop it from offSwitches`
  );
  if (!baseRegistry) {
    const refLabel =
      baseRef ??
      env.OUTCOME_COVERAGE_BASE ??
      `origin/${env.GITHUB_BASE_REF || 'main'}`;
    if (requireBase) {
      errors.push(
        `missing base registry (${refLabel}): cannot verify outcome-coverage ratchet`
      );
    } else {
      warnings.push(
        `no merge base (${refLabel}); outcome-coverage ratchet was skipped locally`
      );
    }
  }
  const summary = summarize(registry);
  const missing = missingResults(registry);
  if (json) {
    log(JSON.stringify({ summary, missing, errors, warnings }, null, 2));
  } else {
    for (const warning of warnings) warn(`warning: ${warning}`);
    for (const error of errors) logError(`error: ${error}`);
    for (const line of missing) log(`promised, not proven: ${line}`);
    log(
      `outcome-coverage: ${summary.covered} of ${summary.actions} actions have an outcome check; ${summary.chatToolsChecked} of ${summary.chatTools} chat tools; core gaps: ${summary.coreGaps.join(', ') || 'none'}${baseRegistry ? '' : ' (no merge base, ratchet skipped)'}`
    );
  }
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
