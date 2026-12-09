import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { measureImage } from '../../marketing/media-baseline.mjs';

const requireFromWeb = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
);
const sharp = requireFromWeb('sharp');

test('measures display dimensions and matches only an exact editorial ratio', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'jovie-media-baseline-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exact = join(directory, 'rotated.jpg');
  const close = join(directory, 'close.png');

  await sharp({
    create: { width: 50, height: 120, channels: 3, background: '#888' },
  })
    .withMetadata({ orientation: 6 })
    .toFile(exact);
  await sharp({
    create: { width: 119, height: 50, channels: 4, background: 'red' },
  }).toFile(close);

  const exactResult = await measureImage(exact);
  assert.equal(exactResult.width, 120);
  assert.equal(exactResult.height, 50);
  assert.equal(exactResult.editorialRatio, true);
  assert.equal(exactResult.chromaticShare, 0);
  assert.equal(exactResult.secondaryHueShare, 0);
  assert.ok(exactResult.lumaResidual < 0.01);

  const closeResult = await measureImage(close);
  assert.equal(closeResult.editorialRatio, false);
  assert.equal(closeResult.chromaticShare, 1);
});
