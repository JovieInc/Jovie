import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readServedBuild } from '../lib/prod-cert-probes.mjs';

/** Project one production comparison into a versioned, append-only artifact batch. */
export const PEN_EVAL_SCHEMA = 'jovie.pen-eval-batch/v1';

/**
 * @param {{ receipt: any, expectedSha: string, before: { sha: string, deploymentId: string | null }, after: { sha: string, deploymentId: string | null }, recordedAt: string }} input
 */
export function productionPenEvalBatch({
  receipt,
  expectedSha,
  before,
  after,
  recordedAt,
}) {
  if (
    !/^[0-9a-f]{40}$/u.test(expectedSha) ||
    before.sha !== expectedSha ||
    after.sha !== expectedSha ||
    before.deploymentId !== after.deploymentId
  ) {
    throw new Error(
      'Production changed or did not serve the expected Pen capture build'
    );
  }
  if (receipt?.schema !== 'pen-still-diff/v1' || receipt.advisory !== false)
    throw new Error('Expected a strict Pen still diff receipt');

  return {
    schema: PEN_EVAL_SCHEMA,
    comparatorSchema: receipt.schema,
    servedSha: before.sha,
    deploymentId: before.deploymentId,
    recordedAt,
    frames: receipt.frames.map(frame => {
      const { judgment } = frame;
      return {
        surface: frame.sectionId.split('/')[0],
        sectionId: frame.sectionId,
        route: frame.route ?? null,
        penNodeId: frame.penNodeId,
        mode: frame.mode,
        viewport: frame.viewport,
        verdict: frame.verdict,
        reason: frame.reason ?? null,
        ssim: judgment?.ssim ?? null,
        boxError: judgment ? Math.abs(judgment.sectionHeightRatio - 1) : null,
        mockupAspectError: judgment?.mockupAspectError ?? null,
        mockupAreaError: judgment?.mockupAreaError ?? null,
      };
    }),
  };
}

/**
 * Capture a single production build and preserve the comparator's exit status.
 * @param {{ out: string, origin: string, expectedSha: string, capture: () => void, fetchImpl?: typeof fetch }} options
 */
export async function recordProductionPenEval({
  out,
  origin,
  expectedSha,
  capture,
  fetchImpl = fetch,
}) {
  const receiptPath = join(out, 'receipt.json');
  const evalPath = join(out, 'pen-eval-batch.json');
  rmSync(receiptPath, { force: true });
  rmSync(evalPath, { force: true });
  const before = await readServedBuild(origin, fetchImpl);
  if (before.sha !== expectedSha)
    throw new Error('Production did not serve the expected Pen capture build');
  let captureFailed = false;
  let captureError;
  try {
    capture();
  } catch (error) {
    captureFailed = true;
    captureError = error;
  }
  if (existsSync(receiptPath)) {
    try {
      const after = await readServedBuild(origin, fetchImpl);
      const batch = productionPenEvalBatch({
        receipt: JSON.parse(readFileSync(receiptPath, 'utf8')),
        expectedSha,
        before,
        after,
        recordedAt: new Date().toISOString(),
      });
      writeFileSync(evalPath, `${JSON.stringify(batch, null, 2)}\n`);
    } catch (error) {
      // The certification reader must not consume an unbound comparison.
      rmSync(receiptPath, { force: true });
      throw error;
    }
  }
  if (captureFailed) throw captureError;
}
