import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { draftLintProgram, parseDraftFindings } from './pen-draft-lint.mjs';

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'pen-marketing-lint.js'),
  'utf8'
);

/**
 * @param {unknown} tree
 * @param {string | string[]} [root]
 */
function lint(tree, root = 'r') {
  const lines = lintRaw(tree, root)
    .split('\n')
    .filter(line => !/^(section rhythm|content (right )?edge)/.test(line));
  const kept = lines.filter(
    line => line && line !== 'pen-marketing-lint: clean'
  );
  return kept.length ? kept.join('\n') : 'pen-marketing-lint: clean';
}

/**
 * @param {any} tree
 * @param {string | string[]} [root]
 */
function lintRaw(tree, root = 'r') {
  const printed = [];
  const trees = Array.isArray(tree) ? tree : [tree];
  const Get = (_id, visitor) => {
    const walk = (node, depth) => {
      let skip = false;
      visitor(node, {
        bounds: node.bounds,
        depth,
        skipChildren: () => {
          skip = true;
        },
      });
      if (!skip) (node.children || []).forEach(child => walk(child, depth + 1));
    };
    walk(
      trees.find(t => t.id === _id),
      0
    );
  };
  vm.runInNewContext(`globalThis.ROOT = ${JSON.stringify(root)};\n${SOURCE}`, {
    Get,
    Print: text => printed.push(text),
  });
  return printed.join('\n');
}

const box = (id, w, h, extra = {}) => ({
  id,
  type: 'rectangle',
  bounds: { x: 0, y: 0, width: w, height: h },
  ...extra,
});
const frame = (children, extra = {}) => ({
  id: 'r',
  type: 'frame',
  bounds: { x: 0, y: 0, width: 1440, height: 900 },
  fill: '#000000',
  children,
  ...extra,
});
const section = (id, children, fill = '#000000') =>
  box(id, 1440, 600, { type: 'frame', fill, children });

test('Dec 5 homepage reports both edge lines and short light streaks', () => {
  const out = lint(
    frame(
      [
        section('hero', [
          box('left', 1, 600, { name: 'Left edge' }),
          box('right', 1, 600, { name: 'Right edge' }),
          box('streak', 48, 1, { name: 'Light streak' }),
        ]),
      ],
      { name: 'homepage' }
    )
  );
  assert.match(out, /vertical grid line: Left edge/);
  assert.match(out, /vertical grid line: Right edge/);
  assert.match(out, /horizontal light streak: Light streak/);
});

test('Dec 5 billing success reports the diagonal crossing the controls', () => {
  const out = lint(
    frame(
      [
        section('receipt', [
          box('diagonal', 112, 46, {
            width: 120,
            height: 1,
            name: 'Line over Go to dashboard and link',
            rotation: 22,
          }),
        ]),
      ],
      { name: 'billing-success' }
    )
  );
  assert.match(out, /diagonal line: Line over Go to dashboard and link/);
});

test('Dec 5 chat entities reports hollow carousel arrows', () => {
  const out = lint(
    frame(
      [
        section('entities', [
          box('count', 100, 32, {
            type: 'frame',
            name: 'Carousel count controls',
            children: [
              box('previous', 12, 12, {
                name: 'Previous arrow',
                stroke: { fill: '#ffffff' },
              }),
              box('next', 12, 12, {
                type: 'text',
                name: 'Next arrow',
                content: '□',
                fontSize: 12,
              }),
            ],
          }),
        ]),
      ],
      { name: 'chat-entities' }
    )
  );
  assert.match(out, /hollow square.*: Previous arrow/);
  assert.match(out, /hollow square.*: Next arrow/);
});

test('Dec 5 workspace table dividers and selection boxes report no findings', () => {
  const out = lintRaw(
    frame(
      [
        section('table', [
          box('row', 1248, 48, {
            type: 'frame',
            bounds: { x: 96, y: 0, width: 1248, height: 48 },
            children: [
              box('selection', 16, 16, {
                name: 'Select row',
                stroke: { fill: '#777777' },
              }),
              box('divider', 1248, 1, { name: 'Row divider', fill: '#303030' }),
            ],
          }),
        ]),
      ],
      { name: 'workspace-table' }
    )
  );
  assert.equal(out, 'pen-marketing-lint: clean');
});

test('the render session passes only findings for the exported node to publish', () => {
  const printed = [];
  vm.runInNewContext(draftLintProgram('billing-node'), {
    Get(id, visit) {
      assert.equal(id, 'billing-node');
      visit(frame([], { id, name: 'billing-success' }), {
        depth: 0,
        bounds: { x: 0, y: 0, width: 1440, height: 900 },
      });
      visit(box('diag', 100, 20, { name: 'Crossing line', type: 'line' }), {
        depth: 1,
        bounds: { x: 0, y: 0, width: 100, height: 20 },
      });
    },
    Print: line => printed.push(line),
  });
  assert.deepEqual(parseDraftFindings(printed.join('\n')), {
    findings: [
      'Remove the thin diagonal line: Crossing line (diag) in billing-success/Crossing line [TASTE-13, ASR-051]',
    ],
  });
});
