import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { buildPrintSvgMock, renderMockupMock, sharpMock } = vi.hoisted(() => ({
  buildPrintSvgMock: vi.fn(({ designName }: { readonly designName: string }) =>
    Buffer.from(`svg:${designName}`)
  ),
  renderMockupMock: vi.fn(async (printFile: Buffer, productType: string) =>
    Buffer.from(`mockup:${productType}:${printFile.toString()}`)
  ),
  sharpMock: vi.fn((input: Buffer) => {
    const pipeline = {
      png: vi.fn(() => pipeline),
      resize: vi.fn(() => pipeline),
      webp: vi.fn(() => pipeline),
      toBuffer: vi.fn(async () => Buffer.from(`rendered:${input.toString()}`)),
    };
    return pipeline;
  }),
}));

vi.mock('sharp', () => ({ default: sharpMock }));
vi.mock('@/lib/merch/artwork', () => ({
  buildPrintSvg: buildPrintSvgMock,
  renderMockup: renderMockupMock,
}));

import { generateInstantMerchProofs } from './generate-instant-merch-proof';

const temporaryRoots: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  buildPrintSvgMock.mockClear();
  renderMockupMock.mockClear();
  sharpMock.mockClear();
  await Promise.all(
    temporaryRoots.splice(0).map(root => rm(root, { recursive: true }))
  );
});

describe('generateInstantMerchProofs', () => {
  it('writes print and garment mockup proofs for every canonical concept', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jovie-instant-merch-proof-'));
    temporaryRoots.push(root);
    const outDir = join(root, 'nested', 'merch');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const outputPaths = await generateInstantMerchProofs(outDir);

    expect(buildPrintSvgMock.mock.calls.map(([params]) => params)).toEqual([
      {
        artistName: 'Tim White',
        designName: 'Tomorrow Sounds',
        lane: 'band_tour_uniform',
        concept: 'Single lyric line over the release artwork palette.',
      },
      {
        artistName: 'Tim White',
        designName: 'The Deep End',
        lane: 'artist_world_artifact',
        concept: 'Cover-art world on a heavyweight hoodie.',
      },
      {
        artistName: 'Tim White',
        designName: 'Take Me Over',
        lane: 'fashion_graphic_item',
        concept: 'Minimal wordmark treatment on a limited cap.',
      },
    ]);
    expect(
      renderMockupMock.mock.calls.map(([, productType]) => productType)
    ).toEqual(['premium tee', 'premium hoodie', 'structured cap']);

    const expectedFiles = [
      'take-me-over-cap-mockup.webp',
      'take-me-over-cap-print.webp',
      'the-deep-end-hoodie-mockup.webp',
      'the-deep-end-hoodie-print.webp',
      'tomorrow-sounds-tee-mockup.webp',
      'tomorrow-sounds-tee-print.webp',
    ];
    await expect(readdir(outDir)).resolves.toEqual(expectedFiles);
    expect(
      outputPaths.map(path => path.slice(outDir.length + 1)).sort()
    ).toEqual(expectedFiles);
    await expect(
      readFile(join(outDir, 'tomorrow-sounds-tee-mockup.webp'), 'utf8')
    ).resolves.toContain('mockup:premium tee');
    expect(sharpMock).toHaveBeenCalledTimes(9);
    expect(log).toHaveBeenCalledTimes(6);
  });
});

describe('instant merch proof concepts', () => {
  it('pass the merch content review and use only marketing-safe releases', async () => {
    const { INSTANT_MERCH_PROOF_CONCEPTS } = await import(
      './generate-instant-merch-proof'
    );
    const { reviewMerchContent } = await import('@/lib/merch/content-review');
    const { MARKETING_SAFE_RELEASE_TITLES } = await import(
      '@/data/marketing/marketingSafeReleases'
    );
    for (const concept of INSTANT_MERCH_PROOF_CONCEPTS) {
      expect(
        reviewMerchContent({
          concept: concept.concept,
          labels: [concept.designName, concept.productType],
        }).verdict
      ).toBe('pass');
      expect(MARKETING_SAFE_RELEASE_TITLES).toContain(concept.designName);
    }
  });
});
