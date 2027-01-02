#!/usr/bin/env node
/**
 * Nix-style content-addressed CI test selection (JOV-18682 pilot).
 *
 *   node scripts/ci-nix-test-selection.mjs plan --base origin/main
 *   node scripts/ci-nix-test-selection.mjs check-fixtures
 *   node scripts/ci-nix-test-selection.mjs validate-ratchet
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkFixtureRatchet,
  checkPlanAgainstFixture,
  loadSelectionRatchet,
  planCiNixTestJobs,
  RATCHET_SCHEMA,
} from './lib/ci-nix-test-selection.mjs';
import { validateRatchetConfig } from './lib/ratchet-core.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function argValue(args, flag) {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

function runPlan(args) {
  const base = argValue(args, '--base') ?? 'origin/main';
  const head = argValue(args, '--head') ?? 'HEAD';
  const plan = planCiNixTestJobs({ cwd: ROOT, baseRef: base, headRef: head });
  process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
}

function runValidateRatchet() {
  const ratchet = loadSelectionRatchet();
  if (ratchet.schema !== RATCHET_SCHEMA) {
    console.error(
      `[ci-nix-test-selection] schema must be ${RATCHET_SCHEMA}; got ${ratchet.schema}`
    );
    process.exitCode = 1;
    return;
  }
  for (const [fixtureId, fixture] of Object.entries(ratchet.fixtures ?? {})) {
    if (
      !Number.isInteger(fixture.maxFreshTestJobs) ||
      fixture.maxFreshTestJobs < 0
    ) {
      console.error(
        `[ci-nix-test-selection] ${fixtureId}: maxFreshTestJobs must be a non-negative integer`
      );
      process.exitCode = 1;
      continue;
    }
    if (fixture.maxFreshTestJobs === 0) continue;
    const core = {
      schemaVersion: 1,
      dimension: fixtureId,
      direction: 'lock_down',
      baseline: fixture.maxFreshTestJobs,
      sampleSize: 0,
      updatedAt: ratchet.updatedAt,
      policy: { marginFraction: 0, improveEpsilon: 0, minSampleSize: 0 },
    };
    const { ok, errors } = validateRatchetConfig(core);
    if (!ok) {
      console.error(`[ci-nix-test-selection] invalid fixture ${fixtureId}:`);
      for (const error of errors) console.error(`  - ${error}`);
      process.exitCode = 1;
    }
  }
  if (process.exitCode !== 1) {
    console.log('[ci-nix-test-selection] ✓ ratchet fixtures valid');
  }
}

function runCheckFixtures() {
  runValidateRatchet();
  if (process.exitCode === 1) return;

  const ratchet = loadSelectionRatchet();
  const failures = [];

  const docsPlan = planCiNixTestJobs({
    cwd: ROOT,
    baseRef: 'HEAD',
    headRef: 'HEAD',
    changedPaths: ['apps/web/AGENTS.md', 'docs/REVIEW_BAR.md'],
  });
  const docsCheck = checkPlanAgainstFixture(
    docsPlan,
    ratchet.fixtures['docs-only-jov-12618']
  );
  if (!docsCheck.ok) failures.push(['docs-only-jov-12618', docsCheck]);

  const noopPlan = planCiNixTestJobs({
    cwd: ROOT,
    baseRef: 'HEAD',
    headRef: 'HEAD',
    changedPaths: [],
  });
  const noopCheck = checkPlanAgainstFixture(
    noopPlan,
    ratchet.fixtures['unchanged-noop']
  );
  if (!noopCheck.ok) failures.push(['unchanged-noop', noopCheck]);

  for (const [fixtureId] of Object.entries(ratchet.fixtures)) {
    const measured =
      fixtureId === 'docs-only-jov-12618'
        ? docsPlan.freshTestJobs
        : fixtureId === 'unchanged-noop'
          ? noopPlan.freshTestJobs
          : null;
    if (measured == null) continue;
    const ratchetResult = checkFixtureRatchet(fixtureId, measured, ratchet);
    if (!ratchetResult.ok) failures.push([fixtureId, ratchetResult]);
  }

  if (failures.length > 0) {
    console.error('[ci-nix-test-selection] ✗ fixture contract failures:');
    for (const [id, detail] of failures) {
      console.error(`  - ${id}: ${JSON.stringify(detail)}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `[ci-nix-test-selection] ✓ fixtures green (skipFraction noop=${noopPlan.skipFraction.toFixed(3)})`
  );
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'plan') runPlan(rest);
else if (command === 'validate-ratchet') runValidateRatchet();
else if (command === 'check-fixtures') runCheckFixtures();
else {
  console.error(
    'Usage: node scripts/ci-nix-test-selection.mjs <plan|check-fixtures|validate-ratchet> [options]'
  );
  process.exitCode = 1;
}
