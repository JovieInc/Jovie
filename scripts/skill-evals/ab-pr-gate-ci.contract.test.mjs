import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeCiReceipts } from './ab-pr-gate-ci.mjs';

const base = '41c03bd965f6cbc9bf2366213a0d5e9aa501b6a0';
const head = 'b4d28f6bd58401b7008348f4a85f66806f08c733';

test('writeCiReceipts evaluates scoped files in parallel', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'ab-ci-'));
  let inflight = 0;
  let maxInflight = 0;
  const mockRun = async () => {
    inflight += 1;
    maxInflight = Math.max(maxInflight, inflight);
    await new Promise(resolve => setTimeout(resolve, 40));
    inflight -= 1;
    return { text: '{"answer":"parallel"}' };
  };

  try {
    const result = await writeCiReceipts({
      base,
      head,
      outDir,
      run: mockRun,
    });
    assert.equal(result.action, 'written');
    assert.ok(result.scoped.length >= 1);
    if (result.scoped.length > 1) {
      assert.ok(
        maxInflight >= 2,
        `expected concurrent evals, saw ${maxInflight}`
      );
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
