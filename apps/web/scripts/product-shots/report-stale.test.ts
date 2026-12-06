import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PRODUCT_SHOTS,
  type ProductShotSpec,
} from '../../lib/screenshots/product-shots';
import { reportStale, runStaleReport, staleDetail } from './report-stale';
import { hashShotSources, hashShotSpec } from './source-hash.mjs';

const SOURCE = 'apps/web/components/Step.tsx';
const SHOT = {
  ...PRODUCT_SHOTS[0],
  id: 'step',
  sources: [SOURCE],
} satisfies ProductShotSpec;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'shot-report-'));
  mkdirSync(dirname(join(root, SOURCE)), { recursive: true });
  writeFileSync(join(root, SOURCE), 'export const v = 1;\n');
  const manifest = {
    step: {
      width: 800,
      height: 400,
      sourceHash: hashShotSources(root, SHOT.sources),
      specHash: hashShotSpec(SHOT),
      renderedAt: '2026-12-06T00:00:00.000Z',
      sources: SHOT.sources,
      bytes: { avif: 1, webp: 1 },
    },
  };
  return { root, manifest, outputPath: join(root, 'github-output') };
}

describe('reportStale', () => {
  it('reports a fresh catalog as clean and writes empty stale ids', () => {
    const { root, manifest, outputPath } = fixture();
    const lines: string[] = [];
    const ids = reportStale({
      repoRoot: root,
      shots: [SHOT],
      manifest,
      outputPath,
      log: line => lines.push(line),
    });
    expect(ids).toEqual([]);
    expect(lines).toEqual(['All product shots match their sources.']);
    expect(readFileSync(outputPath, 'utf8')).toBe(
      'stale_ids=\ndetail=All product shots match their sources.\n'
    );
  });

  it('names a shot whose source changed after it was rendered', () => {
    const { root, manifest, outputPath } = fixture();
    writeFileSync(join(root, SOURCE), 'export const v = 2;\n');
    const ids = reportStale({
      repoRoot: root,
      shots: [SHOT],
      manifest,
      outputPath,
      log: () => undefined,
    });
    expect(ids).toEqual(['step']);
    const output = readFileSync(outputPath, 'utf8');
    expect(output).toContain('stale_ids=step\n');
    expect(output).toContain(`detail=${staleDetail(['step'])}\n`);
  });

  it('fails a stale verification while keeping the default report advisory', () => {
    const { root, manifest } = fixture();
    const options = {
      repoRoot: root,
      shots: [SHOT],
      manifest,
      outputPath: undefined,
      log: () => undefined,
    };

    expect(runStaleReport(['--check'], options)).toBe(0);
    writeFileSync(join(root, SOURCE), 'export const v = 2;\n');
    expect(runStaleReport([], options)).toBe(0);
    expect(runStaleReport(['--check'], options)).toBe(1);
  });

  it('writes no output file outside Actions', () => {
    const { root, manifest } = fixture();
    expect(
      reportStale({
        repoRoot: root,
        shots: [SHOT],
        manifest,
        outputPath: undefined,
        log: () => undefined,
      })
    ).toEqual([]);
  });

  it('reads the committed manifest by default', () => {
    expect(
      Array.isArray(
        reportStale({ outputPath: undefined, log: () => undefined })
      )
    ).toBe(true);
  });
});
