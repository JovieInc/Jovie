import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectMergeGroupFlake } from '../../merge-group-flake-collect.mjs';
import { classifyMergeGroupFailure } from '../merge-group-flake-classify.mjs';

const CI = readFileSync(
  new URL('../../../.github/workflows/ci.yml', import.meta.url),
  'utf8'
);
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

test('merge-group CI classifies flakes in-band and can quarantine', () => {
  assert.match(CI, /ci-merge-group-flake:/);
  assert.match(CI, /scripts\/merge-group-flake-collect\.mjs/);
  assert.match(CI, /github\.event_name == 'merge_group'/);
});

test('in-band collector records a failed merge-group run and classifies it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-flake-'));
  const result = await collectMergeGroupFlake({
    event: { merge_group: { head_sha: HEAD, base_sha: BASE } },
    repository: 'JovieInc/Jovie',
    token: 'token',
    runId: 99,
    runAttempt: 1,
    outDir: dir,
    ledgerPath: join(dir, 'ledger.json'),
    now: '2026-12-30T00:00:00.000Z',
    request: async path => {
      if (path.includes('/jobs'))
        return {
          jobs: [
            {
              name: 'Unit Tests (9/14)',
              conclusion: 'failure',
              steps: [{ name: 'Run tests', conclusion: 'failure' }],
            },
          ],
        };
      throw new Error(`unexpected ${path}`);
    },
  });
  assert.equal(result.record.baseSha, BASE);
  assert.equal(result.classification.kind, 'real');
  assert.equal(result.classification.action, 'keep-red');
});

test('same-SHA green retry classifies as a flake', () => {
  const got = classifyMergeGroupFailure({
    headSha: HEAD,
    conclusion: 'success',
    attempt1Conclusion: 'failure',
    laterAttemptConclusion: 'success',
    failedSubjects: ['job:Unit Tests (9/14)'],
  });
  assert.equal(got.action, 'quarantine');
});
