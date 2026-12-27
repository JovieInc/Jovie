import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { looksDifferent } from '../../e2e/utils/surface-standing';

const flat = (colour: string, width = 64) =>
  sharp({ create: { width, height: 64, channels: 3, background: colour } })
    .png()
    .toBuffer();

describe('surface standing', () => {
  it('sees a surface only when removing it changes what a person sees', async () => {
    const shell = await flat('#131417');
    expect(await looksDifferent(shell, shell)).toBe(false);
    expect(await looksDifferent(shell, await flat('#141518'))).toBe(false);
    expect(await looksDifferent(shell, await flat('#1b1c20'))).toBe(true);
  });

  it('ignores a few stray pixels and never compares different sizes', async () => {
    const shell = await flat('#131417');
    const speck = await sharp(shell)
      .composite([
        {
          input: {
            create: { width: 5, height: 5, channels: 3, background: '#fff' },
          },
          left: 3,
          top: 3,
        },
      ])
      .png()
      .toBuffer();
    expect(await looksDifferent(shell, speck)).toBe(false);
    expect(await looksDifferent(shell, await flat('#131417', 32))).toBe(true);
  });
});
