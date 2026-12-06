import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  productionPenEvalBatch,
  recordProductionPenEval,
} from './pen-eval-ledger.mjs';

const sha = 'a'.repeat(40);
const build = { sha, deploymentId: 'dpl_test' };
const frame = {
  sectionId: 'checkout/pricing',
  route: '/pricing',
  penNodeId: 'pricing-node',
  mode: 'dark',
  viewport: 390,
};
const input = {
  expectedSha: sha,
  before: build,
  after: build,
  recordedAt: '2026-12-06T00:00:00Z',
  receipt: {
    schema: 'pen-still-diff/v1',
    advisory: false,
    frames: [
      {
        ...frame,
        verdict: 'pass',
        judgment: { ssim: 1, sectionHeightRatio: 1, mockupAspectError: 0 },
      },
      {
        ...frame,
        viewport: 1440,
        verdict: 'fail',
        judgment: { ssim: 0.5, sectionHeightRatio: 1.25 },
      },
      {
        ...frame,
        verdict: 'waiting',
        viewport: 768,
        reason: 'capture-auth-missing',
      },
    ],
  },
};

test('retains passing, drifting and unavailable frames with production identity', () => {
  const batch = productionPenEvalBatch(input);
  assert.equal(batch.servedSha, sha);
  assert.equal(batch.schema, 'jovie.pen-eval-batch/v1');
  assert.deepEqual(batch.frames[0], {
    ...frame,
    surface: 'checkout',
    verdict: 'pass',
    reason: null,
    ssim: 1,
    boxError: 0,
    mockupAspectError: 0,
    mockupAreaError: null,
  });
  assert.equal(batch.frames[1].verdict, 'fail');
  assert.equal(batch.frames[1].ssim, 0.5);
  assert.equal(batch.frames[1].boxError, 0.25);
  assert.equal(batch.frames[2].reason, 'capture-auth-missing');
  assert.equal(batch.frames[2].ssim, null);
  assert.equal(batch.frames[2].boxError, null);
});

test('rejects a superseded capture, deployment change and advisory evidence', () => {
  for (const after of [
    { ...build, sha: 'b'.repeat(40) },
    { ...build, deploymentId: 'dpl_new' },
  ]) {
    assert.throws(
      () => productionPenEvalBatch({ ...input, after }),
      /Production changed/
    );
  }
  assert.throws(
    () =>
      productionPenEvalBatch({
        ...input,
        receipt: { ...input.receipt, advisory: true },
      }),
    /strict Pen still diff/
  );
});

test('publishes a failed capture and clears stale evidence if production moves', async t => {
  const out = mkdtempSync(join(tmpdir(), 'pen-eval-batch-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const receiptPath = join(out, 'receipt.json');
  const batchPath = join(out, 'pen-eval-batch.json');
  const opts = {
    out,
    origin: 'https://jov.ie',
    expectedSha: sha,
    capture: () => {
      writeFileSync(receiptPath, JSON.stringify(input.receipt));
      throw new Error('visual differences');
    },
  };
  const response = () =>
    Response.json({ commitSha: sha, deploymentId: build.deploymentId });
  await assert.rejects(
    recordProductionPenEval({
      ...opts,
      fetchImpl: async () => response(),
    }),
    /visual differences/
  );
  assert.equal(JSON.parse(readFileSync(batchPath, 'utf8')).frames.length, 3);

  let probes = 0;
  await assert.rejects(
    recordProductionPenEval({
      ...opts,
      fetchImpl: async () =>
        ++probes === 1
          ? response()
          : Response.json({ commitSha: 'b'.repeat(40) }),
    }),
    /Production changed/
  );
  assert.equal(existsSync(receiptPath), false);
  assert.equal(existsSync(batchPath), false);
});
