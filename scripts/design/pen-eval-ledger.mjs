import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function recordDirections(path, receipt) {
  const row = {
    schema: 'jovie.pen-directions/v1',
    penNodeId: receipt.frame.id,
    digest: receipt.digestBefore,
    ...receipt.directions,
  };
  appendFileSync(path, `${JSON.stringify(row)}\n`, { mode: 0o600 });
}

export function productionEvalRows(receipt, certification, expectedSha) {
  const servedSha = certification?.servedSha;
  if (
    certification?.superseded ||
    !/^[a-f0-9]{40}$/.test(servedSha ?? '') ||
    servedSha !== expectedSha
  ) {
    return [];
  }
  if (
    receipt?.schema !== 'pen-still-diff/v1' ||
    !Array.isArray(receipt.frames)
  ) {
    throw new Error('Expected a pen-still-diff/v1 frame receipt');
  }

  return receipt.frames.map(frame => ({
    schema: 'jovie.pen-eval/v1',
    servedSha,
    surface: frame.sectionId.split('/')[0],
    sectionId: frame.sectionId,
    penNodeId: frame.penNodeId,
    mode: frame.mode,
    viewport: frame.viewport,
    verdict: frame.verdict,
    reason: frame.reason ?? null,
    ssim: frame.judgment?.ssim ?? null,
    boxErrors: frame.judgment
      ? {
          sectionHeight: Math.abs(1 - frame.judgment.sectionHeightRatio),
          mockupAspect: frame.judgment.mockupAspectError,
          mockupArea: frame.judgment.mockupAreaError,
          textBlockY: frame.judgment.textBlockYDelta,
        }
      : null,
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , receiptPath, certificationPath, expectedSha, ledgerPath] =
    process.argv;
  const rows = productionEvalRows(
    JSON.parse(readFileSync(receiptPath, 'utf8')),
    JSON.parse(readFileSync(certificationPath, 'utf8')),
    expectedSha
  );
  if (rows.length > 0) {
    writeFileSync(
      ledgerPath,
      rows.map(row => JSON.stringify(row)).join('\n') + '\n'
    );
  }
}
