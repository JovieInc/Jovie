#!/usr/bin/env node
/**
 * Script contracts (SCRIPT_CONTRACT_NODE_TESTS and SCRIPT_CONTRACT_VITEST_TESTS)
 * run the full catalogs in ci-fast's structural lane (merge groups + main
 * pushes). Aff PR Source Validation runs this selector so PRs pay only for
 * contracts whose derived reads they touch (JOV-16231).
 *
 * History: in the 7 days to 2026-10-12 ~37 merge-group runs failed after green
 * PR CI (production-environment-secrets, biome rule contracts, …). PR Aff
 * then ran both full lists whenever a non-test scripts/ file changed. That
 * kept dynamic readers covered on the PR, but Aff script-contracts became the
 * Ready wall (~40–72s shards on full 270+261 catalogs). Equivalent full-list
 * validation stays on the structural / merge_group / main boundary; PR Aff
 * uses dependency selection so hosted Ready can move under 120s without
 * skipping required contracts at land time.
 *
 * Selection: toolchain diffs (.github/, root package.json, lockfile,
 * biome.json) still force both full lists — they rewrite every contract's
 * runner or inputs. Every other path, including non-test JS/TS under
 * scripts/, uses testsAffectedBy (plus the copy-inventory / shell-IA /
 * sparse-closure unions below). Sparse-checkout closure reads package modules,
 * scripts and workflow manifests recursively, beyond literal test imports.
 * The node and vitest lists run concurrently.
 *
 * Remasure note (JOV-16231 #27400): Aff scripts-only PRs no longer set
 * web=true, so empty web vitest prepartition and late Playwright warm are
 * skipped. This module stays under scripts/ so a scripts-touch remasure PR
 * exercises that path without touching .github (which would force web=true).
 *
 * Usage: node scripts/lib/script-contract-affected.mjs [--list] [changed paths...]
 * With no paths it reads the PR diff via ci-fast-lanes.mjs.
 */

import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  listAllChangedFiles,
  SCRIPT_CONTRACT_NODE_TESTS,
  SCRIPT_CONTRACT_VITEST_TESTS,
  scriptContractNodeArgs,
} from '../ci-fast-lanes.mjs';
import {
  parseSourceGuardBase,
  parseSourceGuardShard,
  partitionSourceGuardEntries,
} from './ci-source-guard-shard.mjs';
import {
  directDependencies,
  testsAffectedBy,
} from './test-file-dependencies.mjs';

// The CLI runs from the checkout root; Source Validation may load this file
// from a trusted base archive elsewhere on disk.
const REPO_ROOT = process.cwd();
const STORY_REGISTRATION_TEST =
  'scripts/lib/__tests__/pr-visual-story-capture-registration.test.mjs';
const STORY_REGISTRATION_DATA =
  '.github/scripts/pr-visual-story-capture-data.mjs';
const STORY_FEATURE_ROOT = 'apps/web/components/features/';
const storyPathsByTrustedRef = new Map();
let localTrustedRef;
// Only toolchain rewrites force the full catalogs on Aff PR. Scripts/ edits
// (test or non-test) use derived selection; structural MQ/main still runs
// every contract. Treating every non-test scripts/ path as full made Aff
// shards pay ~40–72s on 270+261 catalogs (JOV-16231 #27377 remasure).
const FULL_RUN_TOOLCHAIN =
  /^(?:\.github\/.+|package\.json|pnpm-lock\.yaml|biome\.json)$/u;

/** @param {string} file */
export function forcesScriptContractFullRun(file) {
  return FULL_RUN_TOOLCHAIN.test(file);
}

// extract.mjs is at the size ceiling, so this predicate lives with the
// selector and must stay aligned with allowed() there. A public marketing
// source, or anything under scripts/copy-inventory/ (ids.gen.json does not
// force a full run), selects the inventory contract without the full lists.
export const COPY_INVENTORY_TEST = 'scripts/copy-inventory/extract.test.mjs';
export const SHELL_IA_TEST = 'scripts/invariants/shell-ia.test.mjs';
export const PEN_GOLDEN_PATH_TEST =
  'scripts/invariants/pen-golden-path.test.mjs';
// Stay aligned with CHROME_SCAN_ROOTS and isScannable in shell-ia.mjs.
// Importing that module here would pull the layout walker into every selection.
export const SHELL_IA_SCAN_ROOTS = Object.freeze([
  'apps/web/app',
  'apps/web/components/features',
]);
const SPARSE_CLOSURE_TEST =
  'scripts/lib/__tests__/sparse-checkout-import-closure.test.mjs';
const SPARSE_CLOSURE_INPUT =
  /^(?:packages\/|\.github\/(?:actions|workflows)\/|scripts\/.*\.(?:[cm]?[jt]sx?|sh|py)$)/u;

/** @param {string} file */
export function copyInventoryScanPath(file) {
  if (file.startsWith('scripts/copy-inventory/')) return true;
  if (!/^apps\/web\/.+\.(?:tsx?|jsx?)$/u.test(file)) return false;
  if (/(?:\.test\.|\.stories\.|\.d\.ts$|\.gen\.)/u.test(file)) return false;
  const rel = file.slice('apps/web/'.length);
  if (/^components\/(?:ui|atoms|icons)\//u.test(rel)) return false;
  if (/^data\/(?:marketing|product-truth|designSystem)\//u.test(rel))
    return false;
  if (rel.startsWith('lib/')) {
    if (rel.startsWith('lib/content-records/')) return false;
    return /copy|content|labels/iu.test(rel);
  }
  return /^(?:app|components|data)\//u.test(rel);
}

/** @param {string} file */
export function shellIaScanPath(file) {
  if (!/\.tsx$/u.test(file) || /\.(?:test|spec|stories)\.tsx$/u.test(file)) {
    return false;
  }
  return SHELL_IA_SCAN_ROOTS.some(root => file.startsWith(`${root}/`));
}

/**
 * @param {readonly string[]} catalog
 * @param {readonly string[]} selected
 * @param {string} contract
 * @param {boolean} affected
 * @returns {string[]}
 */
function unionAffectedContract(catalog, selected, contract, affected) {
  if (!affected || !catalog.includes(contract) || selected.includes(contract)) {
    return [...selected];
  }
  return [...selected, contract];
}

function storyFileFor(file) {
  return file.endsWith('.stories.tsx')
    ? file
    : file.replace(/\.tsx?$/u, '.states.stories.tsx');
}

export function parseStoryRegistrationMappings(source) {
  const declarations = [
    ...source.matchAll(/export\s+const\s+certConsumerStories\s*=\s*\[/gu),
  ];
  if (declarations.length !== 1) {
    throw new Error('Trusted story registration data is malformed');
  }

  let cursor = declarations[0].index + declarations[0][0].length;
  const skipTrivia = () => {
    while (cursor < source.length) {
      if (/\s/u.test(source[cursor])) {
        cursor += 1;
        continue;
      }
      if (source.startsWith('//', cursor)) {
        const newline = source.indexOf('\n', cursor + 2);
        cursor = newline === -1 ? source.length : newline + 1;
        continue;
      }
      if (source.startsWith('/*', cursor)) {
        const close = source.indexOf('*/', cursor + 2);
        if (close === -1) {
          throw new Error('Trusted story registration data is malformed');
        }
        cursor = close + 2;
        continue;
      }
      break;
    }
  };
  const expect = token => {
    skipTrivia();
    if (source[cursor] !== token) {
      throw new Error('Trusted story registration data is malformed');
    }
    cursor += 1;
  };
  const readString = () => {
    skipTrivia();
    const quote = source[cursor];
    if (quote !== "'" && quote !== '"') {
      throw new Error('Trusted story registration data is malformed');
    }
    cursor += 1;
    const start = cursor;
    while (
      cursor < source.length &&
      source[cursor] !== quote &&
      source[cursor] !== '\\' &&
      source[cursor] !== '\n' &&
      source[cursor] !== '\r'
    ) {
      cursor += 1;
    }
    if (source[cursor] !== quote) {
      throw new Error('Trusted story registration data is malformed');
    }
    const value = source.slice(start, cursor);
    cursor += 1;
    return value;
  };

  const registrations = [];
  while (true) {
    skipTrivia();
    if (source[cursor] === ']') {
      cursor += 1;
      break;
    }
    expect('[');
    const file = readString();
    expect(',');
    const id = readString();
    skipTrivia();
    if (source[cursor] === ',') cursor += 1;
    expect(']');
    if (
      !/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\w./-]+$/u.test(file) ||
      !/^[\w-]+$/u.test(id)
    ) {
      throw new Error('Trusted story registration data is malformed');
    }
    registrations.push([file, id]);
    skipTrivia();
    if (source[cursor] === ',') cursor += 1;
    else if (source[cursor] !== ']') {
      throw new Error('Trusted story registration data is malformed');
    }
  }
  expect(';');
  if (registrations.length === 0) {
    throw new Error('Trusted story registration data is malformed');
  }
  return registrations;
}

export function storyRegistrationPaths(source) {
  return new Set(
    parseStoryRegistrationMappings(source).map(
      ([file]) => `${STORY_FEATURE_ROOT}${storyFileFor(file)}`
    )
  );
}

function trustedStoryPaths(trustedSource) {
  if (trustedSource !== undefined) return storyRegistrationPaths(trustedSource);

  const suppliedRef = process.env.SOURCE_GUARD_TRUSTED_REF;
  const trustedRef =
    suppliedRef === undefined
      ? (localTrustedRef ??= execFileSync(
          'git',
          ['rev-parse', '--verify', 'refs/remotes/origin/main^{commit}'],
          { cwd: REPO_ROOT, encoding: 'utf8' }
        ).trim())
      : parseSourceGuardBase(suppliedRef);
  if (!trustedRef) {
    throw new Error('Trusted story registration base is unavailable');
  }
  if (storyPathsByTrustedRef.has(trustedRef))
    return storyPathsByTrustedRef.get(trustedRef);
  const source = execFileSync(
    'git',
    [
      '--no-replace-objects',
      'show',
      `${trustedRef}:${STORY_REGISTRATION_DATA}`,
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  const paths = storyRegistrationPaths(source);
  storyPathsByTrustedRef.set(trustedRef, paths);
  return paths;
}

function isStoryCandidate(file) {
  return file.startsWith(STORY_FEATURE_ROOT) && file.endsWith('.stories.tsx');
}

/**
 * Local pre-push scope: tests that are the changed file, import it directly, or
 * import a script module that imports it (its direct importers). The full
 * transitive closure (testsAffectedBy) stays CI's job; on a hub module like
 * scripts/lib/remote-hint.mjs it selects 33 contracts, this selects 7.
 * @param {readonly string[]} tests @param {readonly string[]} changed @param {string} root
 */
export function testsNearChange(tests, changed, root) {
  const changes = new Set(changed);
  const near = (/** @type {string} */ file) => {
    try {
      return directDependencies(file, root);
    } catch {
      return new Set();
    }
  };
  return tests.filter(test =>
    test.split(' ').some(part => {
      if (changes.has(part)) return true;
      for (const dep of near(part)) {
        if (changes.has(dep)) return true;
        if (/^scripts\/.+\.(?:mjs|cjs|js)$/u.test(dep))
          for (const upstream of near(dep))
            if (changes.has(upstream)) return true;
      }
      return false;
    })
  );
}

/**
 * @param {readonly string[] | null} changed null = unreadable diff
 * @param {{ root?: string, node?: readonly string[], vitest?: readonly string[], derivedOnly?: boolean, trustedStorySource?: string }} [options]
 * @returns {{ full: boolean, node: string[], vitest: string[] }}
 */
export function selectScriptContracts(changed, options = {}) {
  const root = options.root ?? REPO_ROOT;
  const node = options.node ?? SCRIPT_CONTRACT_NODE_TESTS;
  const vitest = options.vitest ?? SCRIPT_CONTRACT_VITEST_TESTS;
  // derivedOnly is the local pre-push scope: contracts whose files or
  // importers changed. CI never passes it; Aff CI still full-runs only on
  // toolchain diffs (forcesScriptContractFullRun).
  if (
    !options.derivedOnly &&
    (changed === null || changed.some(forcesScriptContractFullRun))
  ) {
    // Partial checkouts (fixtures, sparse archives) run what they contain.
    const present = (/** @type {string} */ test) =>
      test.split(' ').every(part => existsSync(join(root, part)));
    return {
      full: true,
      node: node.filter(present),
      vitest: vitest.filter(present),
    };
  }
  const select = options.derivedOnly ? testsNearChange : testsAffectedBy;
  const changedFiles = changed ?? [];
  const nodeSelected = unionAffectedContract(
    node,
    select(node, changedFiles, root),
    COPY_INVENTORY_TEST,
    changedFiles.some(copyInventoryScanPath)
  );
  const withShellIa = unionAffectedContract(
    node,
    nodeSelected,
    SHELL_IA_TEST,
    changedFiles.some(shellIaScanPath)
  );
  const storyRegistrationContract = vitest.find(test =>
    test.split(' ').includes(STORY_REGISTRATION_TEST)
  );
  const withStoryRegistration =
    storyRegistrationContract &&
    changedFiles.some(
      file =>
        isStoryCandidate(file) &&
        trustedStoryPaths(options.trustedStorySource).has(file)
    )
      ? unionAffectedContract(
          vitest,
          select(vitest, changedFiles, root),
          storyRegistrationContract,
          true
        )
      : select(vitest, changedFiles, root);
  return {
    full: false,
    node: unionAffectedContract(
      node,
      withShellIa,
      PEN_GOLDEN_PATH_TEST,
      changedFiles.some(
        file =>
          file.startsWith('docs/pen-stills/') ||
          file.startsWith('docs/design-system/pen-briefs/')
      )
    ),
    vitest: unionAffectedContract(
      vitest,
      withStoryRegistration,
      SPARSE_CLOSURE_TEST,
      changedFiles.some(file => SPARSE_CLOSURE_INPUT.test(file))
    ),
  };
}

/** @param {string} command @param {string[]} args */
function run(command, args) {
  return new Promise(done => {
    const child = spawn(command, args, { cwd: REPO_ROOT, stdio: 'inherit' });
    child.once('error', () => done(1));
    child.once('exit', code => done(code ?? 1));
  });
}

/**
 * Bound explicit local fan-out without changing CI, defaults or test selection.
 * @param {'node' | 'vitest'} runner
 * @param {string[]} args
 * @param {Record<string, string | undefined>} [env]
 */
export function localContractWorkerArgs(runner, args, env = process.env) {
  const limit = Number(env.VITEST_LOCAL_MAX_WORKERS);
  if (env.CI === 'true' || !Number.isInteger(limit) || limit < 1) return args;
  const flag = runner === 'node' ? '--test-concurrency' : '--maxWorkers';
  if (args.some(arg => arg === flag || arg.startsWith(`${flag}=`))) return args;
  return [`${flag}=${Math.min(limit, 4)}`, ...args];
}

/** @param {string[]} args */
async function main(args) {
  const paths = args.filter(arg => !arg.startsWith('--'));
  const derivedOnly = args.includes('--derived-only');
  const shardArgs = args.filter(arg => arg.startsWith('--shard'));
  if (
    shardArgs.length > 1 ||
    shardArgs.some(arg => !arg.startsWith('--shard='))
  ) {
    throw new Error('Expected at most one --shard=index/count argument');
  }
  const shard = parseSourceGuardShard(shardArgs[0]?.slice('--shard='.length));
  const baseArgs = args.filter(arg => arg.startsWith('--base'));
  if (baseArgs.length > 1 || baseArgs.some(arg => !arg.startsWith('--base='))) {
    throw new Error('Expected at most one --base=commit argument');
  }
  const base = parseSourceGuardBase(baseArgs[0]?.slice('--base='.length));
  const changed =
    paths.length > 0 ? paths : listAllChangedFiles(REPO_ROOT, base);
  // Selection wall (ms) + changed count are for hosted Tim-split remasure
  // receipts on Aff disk-read (JOV-16231 fair after #27442 admission+golden split).
  const selectStarted = performance.now();
  const selection = selectScriptContracts(changed, { derivedOnly });
  const selectMs = Math.round(performance.now() - selectStarted);
  const full = selection.full;
  const node = partitionSourceGuardEntries(selection.node, shard);
  const vitest = partitionSourceGuardEntries(selection.vitest, shard);
  console.log(
    `[script-contracts] ${full ? 'full' : 'affected'}: ${node.length} node, ${vitest.length} vitest select=${selectMs}ms changed=${changed.length}${derivedOnly ? ' (local scope; full list deferred to CI)' : ''}${shard ? ` shard=${shard.index}/${shard.count}` : ''}`
  );
  if (args.includes('--list')) {
    for (const test of [...node, ...vitest]) console.log(test);
    return 0;
  }
  const runs = [];
  for (const args of scriptContractNodeArgs(node))
    runs.push(run(process.execPath, localContractWorkerArgs('node', args)));
  if (vitest.length > 0)
    runs.push(
      run('pnpm', [
        'exec',
        'vitest',
        ...localContractWorkerArgs('vitest', []),
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        '--hookTimeout=120000',
        'run',
        ...vitest.flatMap(test =>
          test.split(' ').map(part => part.replace(/^scripts\//u, ''))
        ),
      ])
    );
  const codes = await Promise.all(runs);
  return codes.find(code => code !== 0) ?? 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main(process.argv.slice(2));
}
