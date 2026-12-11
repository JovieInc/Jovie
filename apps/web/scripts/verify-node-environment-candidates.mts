#!/usr/bin/env tsx
/**
 * Run static DOM-free candidates under vitest.config.node-probe.mts.
 * Usage:
 *   tsx scripts/verify-node-environment-candidates.mts path/to/a.test.ts ...
 *   tsx scripts/verify-node-environment-candidates.mts --scan-lib
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  resolveVerifyCandidates,
  runVerifyBatch,
} from './verify-node-environment-candidates.lib';

const webRoot = resolve(import.meta.dirname, '..');
const listPath = resolve(webRoot, 'tests/node-environment-files.json');
const nodeEntries = JSON.parse(readFileSync(listPath, 'utf8')) as string[];

export function runVerifyNodeEnvironmentCandidatesCli(
  args: string[] = process.argv.slice(2),
  options?: {
    webRoot?: string;
    nodeEntries?: string[];
    runBatch?: (files: string[]) => boolean;
  }
): number {
  const root = options?.webRoot ?? webRoot;
  const entries = options?.nodeEntries ?? nodeEntries;
  const candidates = resolveVerifyCandidates(args, root, entries);
  if (!candidates.length) {
    console.log('No candidates to verify.');
    return 0;
  }

  console.log(`Verifying ${candidates.length} file(s) under node probe…`);
  let failed = 0;
  const batchSize = 40;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    console.log(
      `\nBatch ${Math.floor(i / batchSize) + 1}: ${batch.length} files`
    );
    const ok = runVerifyBatch(batch, root, options?.runBatch);
    if (!ok) {
      failed += batch.length;
      console.error(`Batch failed (${batch.length} files)`);
    }
  }

  if (failed) {
    console.error(`\n${failed} file(s) failed node probe (see batches above).`);
    return 1;
  }
  console.log('\nAll candidates passed under node.');
  return 0;
}

const isMain =
  import.meta.url === pathToFileURL(process.argv[1] ?? '').href ||
  process.argv[1]?.endsWith('verify-node-environment-candidates.mts');
if (isMain) {
  process.exit(runVerifyNodeEnvironmentCandidatesCli());
}
