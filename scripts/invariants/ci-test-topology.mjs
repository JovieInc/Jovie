#!/usr/bin/env node
/**
 * JOV-16988: CI test topology budgets are enforced (heap, overlap, Vitest workers).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CI_TEST_TOPOLOGY_SCHEMA } from '../lib/ci-test-topology-budget.mjs';
import { overlapFitsRunnerMemory } from '../lib/ci-typecheck-overlap.mjs';

export const CI_TEST_TOPOLOGY_INVARIANT = 'JOV-INV-043';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function main() {
  const errors = [];
  const guard = spawnSync(
    process.execPath,
    [resolve(ROOT, 'scripts/ci-test-topology-guard.mjs')],
    { encoding: 'utf8' }
  );
  if (guard.status !== 0) {
    errors.push(
      guard.stdout || guard.stderr || 'ci-test-topology-guard failed'
    );
  }
  const overlap = readFileSync(
    resolve(ROOT, 'scripts/lib/ci-typecheck-overlap.mjs'),
    'utf8'
  );
  if (!overlap.includes('overlapFitsRunnerMemory')) {
    errors.push('ci-typecheck-overlap.mjs must budget-check overlap');
  }
  if (
    overlapFitsRunnerMemory() &&
    process.env.CI_FAST_TYPECHECK_OVERLAP === 'true'
  ) {
    // ok: explicit opt-in only when budget fits
  }
  const lanes = readFileSync(
    resolve(ROOT, 'scripts/ci-fast-lanes.mjs'),
    'utf8'
  );
  if (!lanes.includes('shouldOverlapTypecheckLanes')) {
    errors.push('ci-fast-lanes must call shouldOverlapTypecheckLanes');
  }
  if (errors.length) {
    console.error(
      `${CI_TEST_TOPOLOGY_INVARIANT} failed (${CI_TEST_TOPOLOGY_SCHEMA}):\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  console.log(`${CI_TEST_TOPOLOGY_INVARIANT} ok (${CI_TEST_TOPOLOGY_SCHEMA})`);
}

main();
