// @vitest-environment node

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { expect, it, vi } from 'vitest';
import { CHLOE_CINEMATIC_STILLS } from '@/data/marketing/mediaRecipes';
import {
  cropCinematicStill,
  generateCinematicStills,
} from './cinematic-stills';
import type { ImageGenerationAdapter } from './image-adapter';

async function fixture(width: number, height: number, color: string) {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();
}

it('crops an oversize draft to exact 2.40:1 without resampling or grading', async () => {
  const input = await fixture(127, 75, '#3FAFF3');
  const crop = await cropCinematicStill(input);
  expect(crop).toMatchObject({ width: 120, height: 50, mime: 'image/png' });
  const expected = await sharp(input)
    .extract({ left: 3, top: 12, width: 120, height: 50 })
    .raw()
    .toBuffer();
  expect(await sharp(crop.bytes).raw().toBuffer()).toEqual(expected);
});

it('scores eight crops and sends only the top three gate passes to Opus', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chloe-stills-'));
  try {
    const outDir = join(root, 'rehearsal');
    const orange = await fixture(120, 50, '#DC780A');
    const neutral = await fixture(120, 50, '#202020');
    let index = 0;
    const adapter: ImageGenerationAdapter = {
      provider: 'fixture',
      model: 'fixture/model',
      family: 'fixture',
      generate: vi.fn(async request => {
        for (const { hex } of CHLOE_CINEMATIC_STILLS.palette) {
          expect(request.prompt).toContain(hex);
        }
        expect(request.brief).toContain('album artwork with a face');
        return {
          status: 'generated' as const,
          provider: 'fixture',
          model: 'fixture/model',
          bytes: index++ === 0 ? orange : neutral,
          mime: 'image/png',
          width: 120,
          height: 50,
        };
      }),
    };
    const review = vi.fn(async () => ({
      ok: true,
      judgeModel: 'anthropic/claude-opus-5.5',
      modes: ['focal'],
      notes: [],
    }));
    const report = await generateCinematicStills({
      slot: 'rehearsal',
      outDir,
      adapter,
      review,
    });
    expect(adapter.generate).toHaveBeenCalledTimes(8);
    expect(report.candidates.map(candidate => candidate.score?.passed)).toEqual(
      [false, true, true, true, true, true, true, true]
    );
    expect(review).toHaveBeenCalledTimes(3);
    expect(
      report.shortlist.map(({ assetPath }) => basename(assetPath))
    ).toEqual(['rehearsal-2.png', 'rehearsal-3.png', 'rehearsal-4.png']);
    expect(
      JSON.parse(await readFile(join(outDir, 'shortlist.json'), 'utf8'))
    ).toHaveProperty('shortlist', report.shortlist);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
