#!/usr/bin/env node
/**
 * Run one complementary pack of ci-fast-workflow-contract tests.
 * Usage: node scripts/run-workflow-contract-pack.mjs <1|2|3|4>
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseWorkflowContractPack,
  WORKFLOW_CONTRACT_PACK_COUNT,
} from './lib/workflow-contract-pack-filter.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const pack = parseWorkflowContractPack(process.argv[2]);
if (pack === undefined) {
  process.stderr.write(
    `usage: node scripts/run-workflow-contract-pack.mjs <1..${WORKFLOW_CONTRACT_PACK_COUNT}>\n`
  );
  process.exit(2);
}

const run = spawnSync(
  'pnpm',
  [
    'exec',
    'vitest',
    '--root',
    'scripts',
    '--config',
    'vitest.config.mts',
    'run',
    'lib/__tests__/ci-fast-workflow-contract.test.mjs',
  ],
  {
    cwd: REPO_ROOT,
    env: { ...process.env, JOVIE_WF_CONTRACT_PACK: String(pack) },
    stdio: 'inherit',
  }
);

process.exit(run.status ?? 1);
