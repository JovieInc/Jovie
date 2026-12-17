#!/usr/bin/env node
/**
 * Release-flag lifecycle check (JOV-17470). Policy in scripts/lib/release-flags.mjs.
 *
 *   node scripts/release-flags-check.mjs              validate canon/release-flags.json
 *   node scripts/release-flags-check.mjs --matrix     print the both-path test matrix
 *   node scripts/release-flags-check.mjs --both-paths run each live release flag's tests on and off
 *
 * RELEASE_FLAGS_BASE (default origin/main) names the ref whose legacy list the
 * current one must be a subset of; an unreadable base skips only that check.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  bothPathMatrix,
  LEDGER_PATH,
  readDeclaredFlags,
  validateLedger,
} from './lib/release-flags.mjs';

// Source Validation runs this from trusted main inside the PR checkout, so the
// ledger is read from the working directory. A head older than the ledger skips.
const root = process.cwd();
const readText = path => readFileSync(join(root, path), 'utf8');
if (!existsSync(join(root, LEDGER_PATH))) {
  console.log(`release-flags: skipped (${LEDGER_PATH} is not on this head)`);
  process.exit(0);
}
const ledger = JSON.parse(readText(LEDGER_PATH));

function readBaseLedger() {
  const ref = process.env.RELEASE_FLAGS_BASE || 'origin/main';
  try {
    return JSON.parse(
      execFileSync('git', ['show', `${ref}:${LEDGER_PATH}`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    );
  } catch {
    return null;
  }
}

function check() {
  const errors = validateLedger({
    ledger,
    declared: readDeclaredFlags(readText),
    exists: path => existsSync(join(root, path)),
    baseLedger: readBaseLedger(),
  });
  if (errors.length > 0) {
    for (const error of errors)
      console.error(`::error file=${LEDGER_PATH}::${error}`);
    console.error(
      `release-flags: ${errors.length} problem(s). Doctrine: canon/RELEASE_LOOP.md (Flags: a surface's first launch only).`
    );
    return 1;
  }
  const kinds = {};
  for (const flag of ledger.flags)
    kinds[flag.kind] = (kinds[flag.kind] ?? 0) + 1;
  console.log(
    `release-flags: ok (${JSON.stringify(kinds)}; legacy ${ledger.legacy.length})`
  );
  return 0;
}

function bothPaths() {
  const matrix = bothPathMatrix(ledger);
  if (matrix.length === 0) {
    console.log(
      'release-flags: no live release flags; nothing to run both ways'
    );
    return 0;
  }
  const web = join(root, 'apps/web');
  for (const { name, env, tests } of matrix) {
    for (const value of ['true', 'false']) {
      console.log(`release-flags: ${name} ${env}=${value}`);
      const result = spawnSync(
        'pnpm',
        [
          'exec',
          'vitest',
          'run',
          '--config=vitest.config.mts',
          ...tests.map(test => relative(web, join(root, test))),
        ],
        { cwd: web, stdio: 'inherit', env: { ...process.env, [env]: value } }
      );
      if (result.status !== 0) {
        console.error(
          `::error::${name} tests fail with ${env}=${value}; both paths must pass while the flag is live`
        );
        return 1;
      }
    }
  }
  return 0;
}

const mode = process.argv[2];
if (mode === '--matrix') {
  console.log(JSON.stringify(bothPathMatrix(ledger), null, 2));
  process.exitCode = 0;
} else if (mode === '--both-paths') {
  process.exitCode = bothPaths();
} else {
  process.exitCode = check();
}
