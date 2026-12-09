import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkMediaPairing,
  rankMedia,
  scoreMediaPixels,
  selectMedia,
} from './media-color-fit.mjs';

const gray = [128, 128, 128];
const blue = [17, 175, 255];
const pink = [245, 43, 181];
const red = [231, 34, 25];
const orange = [240, 127, 32];
const entry = (id, colors, semantic = false) => ({
  id,
  fit: scoreMediaPixels(Uint8Array.from(colors.flat())),
  semantic,
});

test('grayscale outranks the actual Take Me Over cover and cannot rescue its pairing', async () => {
  // A reduced copy of the original cover keeps this eval independent of Git LFS.
  const cover = Buffer.from(
    readFileSync(
      new URL('./fixtures/take-me-over.png.base64', import.meta.url),
      'utf8'
    ),
    'base64'
  );
  const neutral = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#808080"/></svg>'
  );
  const ranked = await rankMedia([
    { id: 'take-me-over', image: cover },
    { id: 'grayscale', image: neutral },
  ]);
  assert.equal(ranked[0].id, 'grayscale');
  assert.ok(ranked[0].fit.score > ranked[1].fit.score);
  assert.ok(checkMediaPairing(ranked).length > 0);
  assert.deepEqual(
    selectMedia(ranked, 2).map(({ id }) => id),
    ['grayscale']
  );
});

test('rejects warm versus cool and different scene accents within a row', () => {
  const cool = entry('blue', [blue]);
  assert.ok(checkMediaPairing([cool, entry('orange', [orange])]).length > 0);
  assert.ok(checkMediaPairing([cool, entry('pink', [pink])]).length > 0);
  assert.deepEqual(checkMediaPairing([cool, entry('gray', [gray])]), []);
});

test('requires semantic intent and a scene accent for red details', () => {
  const colors = [...Array(19).fill(gray), red];
  const detail = entry('detail', colors, true);
  const cool = entry('blue', [blue]);
  assert.ok(checkMediaPairing([detail]).length > 0);
  assert.ok(checkMediaPairing([entry('detail', colors), cool]).length > 0);
  assert.deepEqual(checkMediaPairing([detail, cool]), []);
});

test('selects ranked compatible pieces and never fills a row with a clash', () => {
  const ranked = [
    entry('blue', [blue]),
    entry('pink', [pink]),
    entry('gray', [gray]),
  ];
  assert.deepEqual(
    selectMedia(ranked, 3).map(({ id }) => id),
    ['blue', 'gray']
  );
});
