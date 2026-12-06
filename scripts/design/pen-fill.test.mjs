import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillSeeThrough } from './pen-fill.mjs';

test('see-through sections of a draft are filled before it is saved', () => {
  // Four chat drafts on Dec 5 were refused at review for a checkerboard.
  const doc = {
    variables: { 'atom-surface-canvas': { type: 'color' } },
    children: [
      { type: 'frame', name: 'chat-focus-mode', fill: '#030406' },
      {
        type: 'frame',
        name: 'chat-focus-mode',
        children: [
          { type: 'frame', name: 'Desktop 1440', fill: '#00000000' },
          {
            type: 'frame',
            name: 'Mobile 390',
            fill: '#08090B',
            children: [
              {
                type: 'frame',
                name: 'Hero',
                fill: { type: 'image', url: 'cover.png' },
              },
              {
                type: 'frame',
                name: 'Glow',
                fill: { type: 'gradient', gradientType: 'radial' },
              },
            ],
          },
          { type: 'text', name: 'Label' },
        ],
      },
    ],
  };
  const changes = fillSeeThrough(doc, 'chat-focus-mode');
  const drafted = doc.children[1];
  assert.equal(drafted.fill, '$atom-surface-canvas');
  assert.equal(drafted.children[0].fill, '$atom-surface-canvas');
  assert.equal(drafted.children[1].fill, '#08090B');
  assert.equal(drafted.children[1].children[0].fill, '$atom-surface-canvas');
  assert.deepEqual(drafted.children[1].children[1].fill, {
    type: 'gradient',
    gradientType: 'radial',
  });
  assert.equal(drafted.children[2].fill, undefined);
  // The canonical frame of the same name is left alone.
  assert.equal(doc.children[0].fill, '#030406');
  assert.equal(changes.length, 3);
  assert.match(changes[2], /Hero had image fill Pen can't export/);
});

test('a draft that already paints every section is left as it is', () => {
  const doc = {
    children: [
      {
        type: 'frame',
        name: 'billing-success',
        fill: '#08090BFF',
        children: [
          { type: 'frame', name: 'Desktop', fill: '$atom-surface-canvas' },
        ],
      },
    ],
  };
  const before = JSON.stringify(doc);
  assert.deepEqual(fillSeeThrough(doc, 'billing-success'), []);
  assert.equal(JSON.stringify(doc), before);
});
