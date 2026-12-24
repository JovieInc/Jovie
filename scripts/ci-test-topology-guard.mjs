#!/usr/bin/env node
/**
 * CI test topology guard (JOV-16988): fail loud on heap/timeout/worker blowups.
 *
 *   node scripts/ci-test-topology-guard.mjs        # check
 *   node scripts/ci-test-topology-guard.mjs --write  # lower ratchet only
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CI_TEST_TOPOLOGY_SCHEMA,
  HOSTED_RUNNER_RAM_MB,
  MAX_CI_FAST_TYPECHECK_JOB_TIMEOUT_MIN,
  MAX_NATIVE_WEB_TEST_TYPECHECK_SHARDS,
  MAX_VITEST_FORK_HEAP_MB,
  MAX_WEB_TYPECHECK_HEAP_MB,
  MIN_WEB_TEST_TYPECHECK_SHARDS,
} from './lib/ci-test-topology-budget.mjs';
import {
  overlapFitsRunnerMemory,
  RUNNER_MEMORY_MB,
  RUNNER_MEMORY_RESERVE_MB,
  typecheckHeapCeilingsMb,
} from './lib/ci-typecheck-overlap.mjs';
import {
  WEB_TEST_TYPECHECK_HEAP_MB,
  WEB_TEST_TYPECHECK_SHARDS,
} from './lib/web-test-selectors.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RATCHET = join(ROOT, 'scripts/lib/ci-test-topology-guard.ratchet.json');

const WORKFLOW_DIR = join(ROOT, '.github/workflows');

function readWorkflows() {
  const files = [];
  for (const name of readdirSync(WORKFLOW_DIR)) {
    if (name.endsWith('.yml') || name.endsWith('.yaml')) {
      files.push(join(WORKFLOW_DIR, name));
    }
  }
  return files;
}

/** @param {string} text */
function heapMbInWorkflow(text) {
  const values = [];
  for (const match of text.matchAll(/--max-old-space-size=(\d+)/g)) {
    values.push(Number(match[1]));
  }
  return values;
}

/** @param {string} text @param {string} jobNeedle */
function jobTimeoutMinutes(text, jobNeedle) {
  const idx = text.indexOf(`name: ${jobNeedle}`);
  if (idx < 0) return null;
  const slice = text.slice(idx, idx + 4000);
  const m = /timeout-minutes:\s*(\d+)/.exec(slice);
  return m ? Number(m[1]) : null;
}

export function collectTopologyViolations({
  root = ROOT,
  workflows = readWorkflows(),
  ceilingsMb = typecheckHeapCeilingsMb(),
  webTestTypecheckShards = WEB_TEST_TYPECHECK_SHARDS,
} = {}) {
  const errors = [];
  const warnings = [];

  if (webTestTypecheckShards.typescript < MIN_WEB_TEST_TYPECHECK_SHARDS) {
    errors.push(
      `WEB_TEST_TYPECHECK_SHARDS.typescript=${webTestTypecheckShards.typescript} is below ${MIN_WEB_TEST_TYPECHECK_SHARDS} — one cold TypeScript 6 web-tests program exceeds the ${MAX_WEB_TYPECHECK_HEAP_MB} MB heap (JOV-16698)`
    );
  }

  if (webTestTypecheckShards.native > MAX_NATIVE_WEB_TEST_TYPECHECK_SHARDS) {
    errors.push(
      `WEB_TEST_TYPECHECK_SHARDS.native=${webTestTypecheckShards.native} is above ${MAX_NATIVE_WEB_TEST_TYPECHECK_SHARDS} — native shards re-parse shared declarations and double the lane wall time (JOV-17652)`
    );
  }

  if (WEB_TEST_TYPECHECK_HEAP_MB > MAX_WEB_TYPECHECK_HEAP_MB) {
    errors.push(
      `WEB_TEST_TYPECHECK_HEAP_MB=${WEB_TEST_TYPECHECK_HEAP_MB} exceeds budget ${MAX_WEB_TYPECHECK_HEAP_MB} MB — shrink the graph or serialize lanes; do not raise the ceiling`
    );
  }

  const budgetMb = RUNNER_MEMORY_MB - RUNNER_MEMORY_RESERVE_MB;
  if (!overlapFitsRunnerMemory(ceilingsMb, budgetMb)) {
    warnings.push(
      `declared typecheck heaps ${Object.values(ceilingsMb).reduce((a, b) => a + b, 0)} MB exceed hosted budget ${budgetMb} MB — overlap must stay off`
    );
  }

  if (RUNNER_MEMORY_MB !== HOSTED_RUNNER_RAM_MB) {
    errors.push('RUNNER_MEMORY_MB drifted from HOSTED_RUNNER_RAM_MB contract');
  }

  const ciYml = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const typecheckTimeout = jobTimeoutMinutes(ciYml, 'ci-fast (typecheck)');
  if (
    typecheckTimeout !== null &&
    typecheckTimeout > MAX_CI_FAST_TYPECHECK_JOB_TIMEOUT_MIN
  ) {
    errors.push(
      `ci-fast (typecheck) timeout-minutes=${typecheckTimeout} exceeds ${MAX_CI_FAST_TYPECHECK_JOB_TIMEOUT_MIN}`
    );
  }

  const unitHeap = /--max-old-space-size=(\d+)/.exec(
    ciYml.match(/name: Run unit tests[\s\S]{0,800}/)?.[0] ?? ''
  );
  if (unitHeap && Number(unitHeap[1]) > MAX_VITEST_FORK_HEAP_MB) {
    errors.push(
      `Vitest CI fork heap ${unitHeap[1]} MB exceeds ${MAX_VITEST_FORK_HEAP_MB} MB`
    );
  }
  if (
    /--maxWorkers=\$\(nproc\)/.test(ciYml) &&
    ciYml.includes('Run unit tests') &&
    !ciYml.includes('ci-vitest-heap.mjs')
  ) {
    errors.push(
      'hosted unit tests must not use bare --maxWorkers=$(nproc); budget workers via scripts/lib/ci-vitest-heap.mjs'
    );
  }
  if (
    !ciYml.includes('ci-vitest-heap.mjs') &&
    !ciYml.includes('ci-vitest-max-workers.mjs')
  ) {
    errors.push(
      'ci.yml unit tests must resolve workers via scripts/lib/ci-vitest-heap.mjs (or ci-vitest-max-workers.mjs)'
    );
  }

  for (const file of workflows) {
    const rel = relative(root, file);
    const text = readFileSync(file, 'utf8');
    for (const heap of heapMbInWorkflow(text)) {
      if (
        heap > MAX_WEB_TYPECHECK_HEAP_MB &&
        /typecheck|tsc|vitest/i.test(text)
      ) {
        if (heap > 12288) {
          errors.push(
            `${rel}: --max-old-space-size=${heap} exceeds hard cap 12288 MB on typecheck/vitest surfaces`
          );
        }
      }
    }
    if (
      rel === '.github/workflows/ci.yml' &&
      /CI_FAST_TYPECHECK_OVERLAP:\s*['"]?true/.test(text) &&
      !overlapFitsRunnerMemory(ceilingsMb, budgetMb)
    ) {
      errors.push(
        'ci.yml sets CI_FAST_TYPECHECK_OVERLAP=true while declared heaps exceed runner budget'
      );
    }
  }

  return { errors, warnings, ceilingsMb };
}

function main() {
  const write = process.argv.includes('--write');
  const { errors, warnings } = collectTopologyViolations();
  for (const line of warnings)
    console.warn(`[ci-test-topology-guard] warn: ${line}`);
  if (errors.length) {
    console.error(
      `[ci-test-topology-guard] FAIL (${CI_TEST_TOPOLOGY_SCHEMA}):\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  const snapshot = {
    schema: CI_TEST_TOPOLOGY_SCHEMA,
    generatedAt: new Date().toISOString(),
    ceilingsMb: collectTopologyViolations().ceilingsMb,
    webTestTypecheckHeapMb: WEB_TEST_TYPECHECK_HEAP_MB,
  };
  if (write) {
    writeFileSync(RATCHET, `${JSON.stringify(snapshot, null, 2)}\n`);
    console.log(`[ci-test-topology-guard] ratchet written → ${RATCHET}`);
  }
  console.log(`[ci-test-topology-guard] ok (${CI_TEST_TOPOLOGY_SCHEMA})`);
}

if (process.argv[1]?.endsWith('ci-test-topology-guard.mjs')) {
  main();
}
