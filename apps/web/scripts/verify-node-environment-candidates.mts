#!/usr/bin/env tsx
/**
 * Run static DOM-free candidates under vitest.config.node-probe.mts.
 * Usage:
 *   tsx scripts/verify-node-environment-candidates.mts path/to/a.test.ts ...
 *   tsx scripts/verify-node-environment-candidates.mts --scan-lib
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  domFreeTestFilesNotInNodeList,
  expandedNodeFiles,
} from '../tests/node-environment-dom-scan';

const webRoot = resolve(import.meta.dirname, '..');
const listPath = resolve(webRoot, 'tests/node-environment-files.json');
const nodeEntries = JSON.parse(readFileSync(listPath, 'utf8')) as string[];

function runBatch(files: string[]): boolean {
  if (!files.length) return true;
  const result = spawnSync(
    'pnpm',
    [
      'exec',
      'vitest',
      'run',
      '--config=vitest.config.node-probe.mts',
      '--pool=forks',
      '--maxWorkers=2',
      ...files,
    ],
    { cwd: webRoot, stdio: 'inherit', env: { ...process.env, CI: 'true' } }
  );
  return result.status === 0;
}

const args = process.argv.slice(2);
let candidates: string[];
if (args[0] === '--scan-lib') {
  candidates = domFreeTestFilesNotInNodeList(webRoot, nodeEntries).filter(p =>
    p.startsWith('lib/')
  );
} else if (args[0] === '--scan-all') {
  candidates = domFreeTestFilesNotInNodeList(webRoot, nodeEntries);
} else {
  candidates = args;
}

const nodeSet = new Set(expandedNodeFiles(webRoot, nodeEntries));
candidates = candidates.filter(f => !nodeSet.has(f));

if (!candidates.length) {
  console.log('No candidates to verify.');
  process.exit(0);
}

console.log(`Verifying ${candidates.length} file(s) under node probe…`);
const batchSize = 40;
let failed = 0;
for (let i = 0; i < candidates.length; i += batchSize) {
  const batch = candidates.slice(i, i + batchSize);
  console.log(
    `\nBatch ${Math.floor(i / batchSize) + 1}: ${batch.length} files`
  );
  if (!runBatch(batch)) {
    failed += batch.length;
    console.error(`Batch failed (${batch.length} files)`);
  }
}

if (failed) {
  console.error(`\n${failed} file(s) failed node probe (see batches above).`);
  process.exit(1);
}
console.log('\nAll candidates passed under node.');
