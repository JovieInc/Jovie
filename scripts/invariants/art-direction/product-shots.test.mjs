import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  edgeViolations,
  entryViolations,
  parseDisplayWidths,
  ratioFromId,
  uniformArtSlots,
} from './product-shots.mjs';

const GOOD = {
  width: 1248 * 2,
  height: 624 * 2,
  capture: {
    dpr: 2,
    cssWidth: 1248,
    cssHeight: 624,
    minTextPx: 12,
    truncated: [],
  },
};

function image(width, height, paint) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const v = paint(x, y);
      data.fill(v, (y * width + x) * 3, (y * width + x) * 3 + 3);
    }
  }
  return data;
}

describe('product shot entries', () => {
  it('passes a 2x, 2:1, 12px, untruncated shot', () => {
    assert.deepEqual(entryViolations('home-work-list-2x1', GOOD, 1248), []);
  });

  it('flags each failing fact once (deliberate red fixture)', () => {
    const bad = {
      width: 1000,
      height: 600,
      capture: {
        dpr: 2,
        cssWidth: 500,
        cssHeight: 300,
        minTextPx: 9,
        truncated: ['row'],
      },
    };
    assert.deepEqual(entryViolations('home-work-list-2x1', bad, 1248), [
      'aspect:home-work-list-2x1',
      'text-size:home-work-list-2x1',
      'truncation:home-work-list-2x1',
    ]);
  });

  it('requires 3x for hero shots and flags a resampled-wide image', () => {
    const two = { ...GOOD, capture: { ...GOOD.capture, dpr: 2 } };
    assert.deepEqual(entryViolations('home-hero-cockpit-2x1', two, 1248), [
      'resolution:home-hero-cockpit-2x1',
    ]);
    const wide = { ...GOOD, width: 2000, height: 1000 };
    assert.deepEqual(entryViolations('setup-claim', wide, 800), [
      'resolution:setup-claim',
    ]);
  });

  it('exempts phone ids from aspect and rejects an unknown ratio suffix', () => {
    const odd = { width: 700, height: 1000 };
    assert.deepEqual(entryViolations('home-profile-phone-9x16', odd, 400), []);
    assert.deepEqual(
      entryViolations('home-x-7x3', { width: 700, height: 300 }, 400),
      ['aspect:home-x-7x3']
    );
    assert.equal(ratioFromId('plain-id'), null);
  });

  it('reads display widths for base and mobile variants', () => {
    const source = `    id: 'a',\n    displayWidth: 358,\n    mobile: {\n      displayWidth: 300,\n    },\n    id: 'b',\n    displayWidth: 560,\n`;
    const widths = parseDisplayWidths(source);
    assert.equal(widths.get('a'), 358);
    assert.equal(widths.get('a--mobile'), 300);
    assert.equal(widths.get('b'), 560);
  });
});

describe('crop edge uniformity', () => {
  it('passes a flat canvas', () => {
    assert.deepEqual(
      edgeViolations(
        image(64, 64, () => 8),
        64,
        64,
        3
      ),
      []
    );
  });

  it('fails the side where a glyph is cut by the crop', () => {
    // Bright 3px-wide mark touching the left edge.
    const cut = image(64, 64, (x, y) => (x < 4 && y >= 28 && y < 31 ? 240 : 8));
    assert.deepEqual(edgeViolations(cut, 64, 64, 3), ['left']);
  });

  it('fails a noisy edge by stddev', () => {
    const noisy = image(64, 64, (x, y) =>
      y < 4 ? ((x * 37) % 2 === 0 ? 0 : 30) : 8
    );
    assert.ok(edgeViolations(noisy, 64, 64, 3).includes('top'));
  });
});

describe('empty album art', () => {
  const slot = { x: 4, y: 4, w: 16, h: 16 };
  const withArt = paint => image(48, 48, paint);

  it('flags a captured placeholder fact (failing fixture)', () => {
    const bad = {
      ...GOOD,
      capture: { ...GOOD.capture, emptyArt: ['artwork-slot@4,4 placeholder'] },
    };
    assert.deepEqual(entryViolations('home-work-list-2x1', bad, 1248), [
      'empty-art:home-work-list-2x1',
    ]);
  });

  it('flags a uniform square and passes textured art (pixel fallback)', () => {
    const blank = withArt(() => 30);
    assert.equal(uniformArtSlots(blank, 48, 48, 3, [slot], 2).length, 1);
    const art = withArt((x, y) =>
      x < 8 + 4 && y < 40 ? (x * 7 + y * 13) % 200 : 30
    );
    assert.equal(uniformArtSlots(art, 48, 48, 3, [slot], 1).length, 0);
  });
});
