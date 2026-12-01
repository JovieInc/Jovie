#!/usr/bin/env node
/**
 * Script contracts (SCRIPT_CONTRACT_NODE_TESTS and SCRIPT_CONTRACT_VITEST_TESTS)
 * run only in ci-fast's structural lane, i.e. merge groups and main pushes.
 * In the 7 days to 2026-10-12 they failed about 37 merge-group runs after a
 * green PR CI: production-environment-secrets (13), the biome rule contracts
 * after a Biome bump (8), deprecation-clearance, backlog and pr-size-guard
 * contracts. This runs the affected ones at PR time.
 *
 * Selection: a diff under .github/, or of the root package.json, the lockfile,
 * biome.json, or a non-test JS/TS file under scripts/, can change any
 * contract's inputs or toolchain, so it runs both full lists. That is the
 * 2026-10-12 rule (37 merge-group failures after a green PR). Python, data,
 * and other non-JS paths under scripts/ cannot change those inputs, so they
 * use the derived selector (testsAffectedBy), same as any other diff. Package
 * changes also run sparse-checkout closure: its recursive reads cannot be
 * inferred from literal imports, including newly added declaration files.
 * A scannable route or feature tsx is not an import of the shell IA contract,
 * so that ratchet is unioned the same way as the copy inventory. The node
 * and vitest lists run concurrently.
 *
 * Usage: node scripts/lib/script-contract-affected.mjs [--list] [changed paths...]
 * With no paths it reads the PR diff via ci-fast-lanes.mjs.
 */

import { spawn } from 'node:child_process';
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
// Non-test JS/TS under scripts/ stays on the full list (header above). A
// .py / other non-JS path, or a test / __tests__ file, does not: those cannot
// change every contract's toolchain or inputs, and treating *.test.mjs as a
// full-run trigger made a two-file Mut floor PR run 240+242 contracts (~205s)
// while the same affected selection is ~35+43 (~60s) and frees CPU for the
// parallel merged-with-base pole.
const FULL_RUN_TOOLCHAIN =
  /^(?:\.github\/.+|package\.json|pnpm-lock\.yaml|biome\.json)$/u;
const FULL_RUN_SCRIPTS_SRC = /^scripts\/.+\.(?:mjs|cjs|js|ts|mts|tsx)$/u;
const SCRIPT_TEST_PATH = /(?:^|\/)__tests__\/|\.(?:test|spec)\./u;

/** @param {string} file */
export function forcesScriptContractFullRun(file) {
  if (FULL_RUN_TOOLCHAIN.test(file)) return true;
  if (!FULL_RUN_SCRIPTS_SRC.test(file)) return false;
  return !SCRIPT_TEST_PATH.test(file);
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
 * @param {{ root?: string, node?: readonly string[], vitest?: readonly string[], derivedOnly?: boolean }} [options]
 * @returns {{ full: boolean, node: string[], vitest: string[] }}
 */
export function selectScriptContracts(changed, options = {}) {
  const root = options.root ?? REPO_ROOT;
  const node = options.node ?? SCRIPT_CONTRACT_NODE_TESTS;
  const vitest = options.vitest ?? SCRIPT_CONTRACT_VITEST_TESTS;
  // derivedOnly is the local pre-push scope: contracts whose files or
  // importers changed. CI never passes it, so CI keeps the full-list rule
  // for toolchain / non-test scripts/ diffs (forcesScriptContractFullRun).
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
      select(vitest, changedFiles, root),
      SPARSE_CLOSURE_TEST,
      changedFiles.some(file => file.startsWith('packages/'))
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
  const selection = selectScriptContracts(changed, { derivedOnly });
  const full = selection.full;
  const node = partitionSourceGuardEntries(selection.node, shard);
  const vitest = partitionSourceGuardEntries(selection.vitest, shard);
  console.log(
    `[script-contracts] ${full ? 'full' : 'affected'}: ${node.length} node, ${vitest.length} vitest${derivedOnly ? ' (local scope; full list deferred to CI)' : ''}${shard ? ` shard=${shard.index}/${shard.count}` : ''}`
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
