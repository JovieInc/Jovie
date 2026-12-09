import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateViewportFrame, frameOffsets } from './viewport-frame.mjs';

const viewport = { width: 1000, height: 800 };
const bounds = { left: 40, right: 340, top: 200, bottom: 280 };
/** @param {string} source */
const item = (source, box = bounds) => ({ source, ...box });
const leftHero = item('Left hero', {
  left: 0,
  right: 450,
  top: 200,
  bottom: 600,
});
const rightHero = item('Right hero', {
  left: 550,
  right: 1000,
  top: 200,
  bottom: 600,
});

/** @type {[string, Partial<Parameters<typeof evaluateViewportFrame>[0]>, ReturnType<typeof evaluateViewportFrame>][]} */
const cases = [
  [
    'two accents',
    {
      accents: [
        { hue: 'pink', source: '--pink' },
        { hue: 'blue', source: '--blue' },
      ],
    },
    [{ rule: 'multiple-accent-hues', sources: ['--pink', '--blue'] }],
  ],
  [
    'one hue from two sources',
    {
      accents: [
        { hue: 'pink', source: '--pink' },
        { hue: 'pink', source: 'Hero art' },
      ],
    },
    [],
  ],
  [
    'two primary CTAs',
    {
      primaryActions: [item('Get started'), item('Join now')],
    },
    [
      {
        rule: 'multiple-primary-actions',
        sources: ['Get started', 'Join now'],
      },
    ],
  ],
  [
    'title outside the middle 60%',
    {
      headings: [
        item('Hero title'),
        item('Next section', { ...bounds, bottom: 641 }),
      ],
    },
    [],
  ],
  [
    'two centered headings',
    {
      headings: [
        item('Hero title'),
        item('Next section', { ...bounds, top: 500, bottom: 640 }),
      ],
    },
    [{ rule: 'multiple-headings', sources: ['Hero title', 'Next section'] }],
  ],
  [
    'competing hero images',
    { images: [leftHero, rightHero] },
    [{ rule: 'competing-images', sources: ['Left hero', 'Right hero'] }],
  ],
  [
    'stacked heroes',
    { images: [leftHero, { ...rightHero, top: 600, bottom: 850 }] },
    [],
  ],
  [
    'image sliver beside a focal image',
    {
      images: [leftHero, { ...rightHero, top: -350, bottom: 50 }],
    },
    [{ rule: 'image-sliver', sources: ['Left hero', 'Right hero'] }],
  ],
  [
    'image with exactly 15 percent visible',
    { images: [leftHero, { ...rightHero, top: -340, bottom: 60 }] },
    [],
  ],
  [
    'image sliver without a focal image',
    {
      images: [{ ...rightHero, top: -350, bottom: 50 }],
    },
    [],
  ],
  [
    'clipped headline',
    { clippedText: ['Hero heading'] },
    [{ rule: 'clipped-text', sources: ['Hero heading'] }],
  ],
];

for (const [label, facts, expected] of cases) {
  test(label, () => {
    assert.deepEqual(
      evaluateViewportFrame({ ...viewport, ...facts }),
      expected
    );
  });
}

test('half-viewport sampling includes the final reachable position once', () => {
  assert.deepEqual(frameOffsets(1850, 800), [0, 400, 800, 1050]);
  assert.deepEqual(frameOffsets(1600, 800), [0, 400, 800]);
  assert.deepEqual(frameOffsets(600, 800), [0]);
  assert.deepEqual(frameOffsets(800, 800), [0]);
});
