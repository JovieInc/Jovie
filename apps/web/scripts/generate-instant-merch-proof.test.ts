import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { renderMerchLanePrintMock, renderMockupMock, sharpMock } = vi.hoisted(
  () => ({
    renderMerchLanePrintMock: vi.fn(
      async ({ phrase }: { readonly phrase: string | null }) =>
        Buffer.from(`print:${phrase}`)
    ),
    renderMockupMock: vi.fn(async (printFile: Buffer, productType: string) =>
      Buffer.from(`mockup:${productType}:${printFile.toString()}`)
    ),
    sharpMock: vi.fn((input: Buffer) => {
      const pipeline = {
        png: vi.fn(() => pipeline),
        resize: vi.fn(() => pipeline),
        webp: vi.fn(() => pipeline),
        toBuffer: vi.fn(async () =>
          Buffer.from(`rendered:${input.toString()}`)
        ),
      };
      return pipeline;
    }),
  })
);

vi.mock('sharp', () => ({ default: sharpMock }));
vi.mock('@/lib/merch/artwork', () => ({
  renderMerchLanePrint: renderMerchLanePrintMock,
  renderMockup: renderMockupMock,
}));

import { generateInstantMerchProofs } from './generate-instant-merch-proof';

const temporaryRoots: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  renderMerchLanePrintMock.mockClear();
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

    expect(
      renderMerchLanePrintMock.mock.calls.map(([params]) => params)
    ).toEqual([
      {
        artistName: 'Tim White',
        phrase: 'Never Say A Word',
        lane: 'band_tour_uniform',
      },
      {
        artistName: 'Tim White',
        phrase: 'The Deep End',
        lane: 'artist_world_artifact',
      },
      {
        artistName: 'Tim White',
        phrase: 'Take Me Over',
        lane: 'fashion_graphic_item',
      },
    ]);
    expect(
      renderMockupMock.mock.calls.map(([, productType]) => productType)
    ).toEqual(['premium tee', 'premium hoodie', 'structured cap']);

    const expectedFiles = [
      'never-say-a-word-tee-mockup.webp',
      'never-say-a-word-tee-print.webp',
      'take-me-over-cap-mockup.webp',
      'take-me-over-cap-print.webp',
      'the-deep-end-hoodie-mockup.webp',
      'the-deep-end-hoodie-print.webp',
    ];
    await expect(readdir(outDir)).resolves.toEqual(expectedFiles);
    expect(
      outputPaths.map(path => path.slice(outDir.length + 1)).sort()
    ).toEqual(expectedFiles);
    await expect(
      readFile(join(outDir, 'never-say-a-word-tee-mockup.webp'), 'utf8')
    ).resolves.toContain('mockup:premium tee');
    expect(sharpMock).toHaveBeenCalledTimes(6);
    expect(log).toHaveBeenCalledTimes(6);
  });
});
