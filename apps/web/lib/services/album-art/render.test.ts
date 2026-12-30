import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { resolveAppPath } from '@/lib/filesystem-paths';

vi.mock('server-only', () => ({}));

import { canDrawOnCover, renderAlbumArtCandidate } from './render';
import { ALBUM_ART_STYLES } from './styles';

async function flatBackground(): Promise<Buffer> {
  return sharp({
    create: { width: 400, height: 400, channels: 3, background: '#203040' },
  })
    .png()
    .toBuffer();
}

/** Share of near-white pixels: the words are the only light thing drawn. */
async function lightShare(image: Buffer): Promise<number> {
  const { data } = await sharp(image)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data.reduce((n, value) => n + (value > 200 ? 1 : 0), 0) / data.length;
}

describe('cover rendering', () => {
  it.each(Object.values(ALBUM_ART_STYLES))(
    'draws readable words in the $label style',
    async style => {
      const { fullRes, preview } = await renderAlbumArtCandidate({
        background: await flatBackground(),
        releaseTitle: 'Night Bus',
        artistName: 'Nora Vale',
        style,
      });
      expect(await sharp(fullRes).metadata()).toMatchObject({
        width: 3000,
        height: 3000,
      });
      // Missing glyphs come out as thin dashes, about a tenth of this.
      expect(await lightShare(preview)).toBeGreaterThan(0.002);
    }
  );

  it('ships its own font, because the server has none', () => {
    const config = readFileSync(resolveAppPath('next.config.js'), 'utf8');
    expect(config).toContain("'public/fonts/Satoshi-Bold.ttf'");
    expect(
      readFileSync(resolveAppPath('public', 'fonts', 'Satoshi-Bold.ttf')).length
    ).toBeGreaterThan(0);
  });

  it('keeps a very long title on the cover', async () => {
    const { preview } = await renderAlbumArtCandidate({
      background: await flatBackground(),
      releaseTitle: Array.from({ length: 80 }, () => 'everything').join(' '),
      artistName: 'Nora Vale',
      style: ALBUM_ART_STYLES.neo_pop_collage,
    });
    const top = await sharp(preview)
      .extract({ left: 0, top: 0, width: 1000, height: 300 })
      .toBuffer();
    expect(await lightShare(top)).toBe(0);
  });

  it('leaves the picture clean when the font has no letters for the words', async () => {
    const { preview } = await renderAlbumArtCandidate({
      background: await flatBackground(),
      releaseTitle: '夜のバス',
      artistName: 'Нора',
      style: ALBUM_ART_STYLES.neo_pop_collage,
    });
    expect(await lightShare(preview)).toBe(0);
  });

  it.each([
    ['Beyoncé', true],
    ['R&B <3', true],
    ['Søn, pt. 2 (Live)', true],
    ['夜のバス', false],
    ['Good Days 🌞', false],
    ['  ', false],
  ])('knows whether it can draw %s', (text, drawable) => {
    expect(canDrawOnCover(text)).toBe(drawable);
  });
});
