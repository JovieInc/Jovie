import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  resolveVerifyCandidates,
  runVerifyBatch,
  verifyCandidatesInBatches,
} from './verify-node-environment-candidates.lib';
import { runVerifyNodeEnvironmentCandidatesCli } from './verify-node-environment-candidates.mts';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('verify-node-environment-candidates.lib', () => {
  it('returns explicit args not already routed to node', () => {
    const entries = ['lib/foo.test.ts', 'tests/unit/**'];
    const candidates = resolveVerifyCandidates(
      ['lib/bar.test.ts', 'lib/foo.test.ts'],
      webRoot,
      entries
    );
    expect(candidates).toEqual(['lib/bar.test.ts']);
  });

  it('runVerifyBatch short-circuits empty batches', () => {
    const runBatch = (files: string[]) => files;
    expect(runVerifyBatch([], webRoot, runBatch as never)).toBe(true);
  });

  it('verifyCandidatesInBatches counts failed files', () => {
    const result = verifyCandidatesInBatches(
      ['a.test.ts', 'b.test.ts', 'c.test.ts'],
      webRoot,
      {
        batchSize: 2,
        runBatch: files => files.length === 1,
      }
    );
    expect(result.failed).toBe(2);
  });
});

describe('runVerifyNodeEnvironmentCandidatesCli', () => {
  it('exits 0 when every candidate is already on node', () => {
    const entries = ['lib/already-routed.test.ts'];
    const code = runVerifyNodeEnvironmentCandidatesCli(
      ['lib/already-routed.test.ts'],
      { webRoot, nodeEntries: entries, runBatch: () => true }
    );
    expect(code).toBe(0);
  });

  it('returns 1 when a batch runner fails', () => {
    const code = runVerifyNodeEnvironmentCandidatesCli(
      ['lib/pending.test.ts'],
      {
        webRoot,
        nodeEntries: [],
        runBatch: () => false,
      }
    );
    expect(code).toBe(1);
  });

  it('returns 0 when batch runner succeeds', () => {
    const code = runVerifyNodeEnvironmentCandidatesCli(
      ['lib/pending.test.ts'],
      {
        webRoot,
        nodeEntries: [],
        runBatch: () => true,
      }
    );
    expect(code).toBe(0);
  });
});
