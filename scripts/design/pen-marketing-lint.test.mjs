import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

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
const text = (id, fontSize, height, extra = {}) => ({
  id,
  type: 'text',
  content: 'Hello world',
  fontSize,
  bounds: { x: 0, y: 0, width: 400, height },
  fill: '#ffffff',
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

test('clean neutral frame passes', () => {
  assert.equal(
    lint(frame([section('s', [text('h', 48, 116)])])),
    'pen-marketing-lint: clean'
  );
});

test('flags headings and eyebrows over their line budget', () => {
  const out = lint(
    frame([
      section('s', [
        text('h1', 48, 3 * 58),
        text('h3', 28, 4 * 34),
        text('e', 12, 30, { letterSpacing: 1 }),
      ]),
    ])
  );
  assert.match(out, /H1\/H2 3 lines/);
  assert.match(out, /H3 4 lines/);
  assert.match(out, /eyebrow 2 lines/);
});

test('flags light text on a light card and ignores a name containing grid', () => {
  const out = lint(
    frame([
      section('s', [
        box('card', 300, 200, {
          name: 'Main Grid',
          type: 'frame',
          fill: '#ffffff',
          children: [text('t', 16, 20, { fill: '#F7F8F8' })],
        }),
      ]),
    ])
  );
  assert.match(out, /contrast 1\.\d+ < 4\.5/);
  assert.doesNotMatch(out, /grid lines/);
});

test('flags big chromatic fills but allows dots and hairlines', () => {
  assert.match(
    lint(frame([section('s', [box('big', 600, 300, { fill: '#3b82f6' })])])),
    /chromatic fill #3b82f6 600x300/
  );
  assert.equal(
    lint(
      frame([
        section('s', [box('dot', 8, 8, { fill: '#3b82f6' })]),
        section('t', [box('rule', 600, 1, { fill: '#3b82f6' })]),
      ])
    ),
    'pen-marketing-lint: clean'
  );
});

test('allows one colour focal point per section, flags a second, exempts sets of 3+', () => {
  const dots = n =>
    section(
      's',
      Array.from({ length: n }, (_, i) =>
        box(`d${i}`, 8, 8, { fill: i % 2 ? '#a855f7' : '#3b82f6' })
      )
    );
  assert.match(lint(frame([dots(2)])), /color focal points: 2 in r\/s/);
  assert.equal(
    lint(frame([dots(1), section('t', [box('x', 8, 8, { fill: '#a855f7' })])])),
    'pen-marketing-lint: clean'
  );
  assert.equal(lint(frame([dots(5)])), 'pen-marketing-lint: clean');
});

test('counts ungraded images as colour and exempts graded ones', () => {
  const img = (id, name) =>
    box(id, 300, 150, { name, fill: { type: 'image' } });
  const dot = box('dot', 8, 8, { fill: '#3b82f6' });
  assert.match(
    lint(frame([section('s', [img('p', 'Photo'), dot])])),
    /color focal points: 2/
  );
  assert.equal(
    lint(frame([section('s', [img('p', 'images/graded cover'), dot])])),
    'pen-marketing-lint: clean'
  );
});

test('enforces Jovie brand casing outside code text', () => {
  const t = (content, extra) =>
    text('b', 16, 20, { content, fill: '#ffffff', ...extra });
  assert.match(lint(frame([section('s', [t('JOVIE')])])), /brand casing/);
  assert.match(
    lint(frame([section('s', [t('Open jovie today')])])),
    /brand casing/
  );
  assert.match(
    lint(frame([section('s', [t('Jovie', { textTransform: 'uppercase' })])])),
    /brand casing/
  );
  assert.equal(
    lint(
      frame([
        section('s', [
          t('Jovie'),
          t('jovie artist get', { fontFamily: 'Geist Mono' }),
          t('jov.ie/jovie'),
        ]),
      ])
    ),
    'pen-marketing-lint: clean'
  );
});

test('flags three parallel hairlines as a grid lattice', () => {
  const lines = [0, 1, 2].map(i => box(`l${i}`, 800, 1, { fill: '#222222' }));
  assert.match(
    lint(
      frame([
        section('s', [box('g', 800, 400, { type: 'frame', children: lines })]),
      ])
    ),
    /grid lines: 3 horizontal/
  );
  assert.equal(
    lint(
      frame([
        section('s', [
          box('g', 800, 400, { type: 'frame', children: lines.slice(0, 2) }),
        ]),
      ])
    ),
    'pen-marketing-lint: clean'
  );
});

const shader = (id, accent, rise = 0, wave = 0, spread = 0) =>
  box(id, 1440, 300, {
    fill: { type: 'shader', uniforms: { accent, rise, wave, spread } },
  });
const page = (name, field) => ({
  ...frame([section('s', [field])]),
  id: name,
  name,
});

test('flags framed media off the cinematic aspects but not frameless bands or 2:1', () => {
  const img = (id, w, h, extra) =>
    box(id, w, h, { fill: { type: 'image' }, ...extra });
  assert.match(
    lint(frame([section('s', [img('a', 800, 600, { cornerRadius: 12 })])])),
    /media aspect 1\.33:1/
  );
  assert.doesNotMatch(
    lint(
      frame([
        section('s', [img('a', 800, 400, { cornerRadius: 12 })]),
        section('t', [img('b', 1440, 900)]),
      ])
    ),
    /media aspect/
  );
});

test('flags header children that drift off one centre line', () => {
  const header = items => ({
    id: 'h',
    name: 'Header',
    type: 'frame',
    bounds: { x: 0, y: 0, width: 1440, height: 64 },
    children: items,
  });
  const item = (id, y, h) => ({
    id,
    type: 'frame',
    bounds: { x: 0, y, width: 80, height: h },
  });
  assert.match(
    lint(frame([header([item('m', 16, 32), item('n', 20, 32)])])),
    /centre line drift 4\.0px/
  );
  assert.equal(
    lint(frame([header([item('m', 16, 32), item('n', 20, 24)])])),
    'pen-marketing-lint: clean'
  );
});

test('closing fields: unique across pages, blue/purple off the homepage', () => {
  const run = (a, b) =>
    lint([page('Home', a), page('Artists', b)], ['Home', 'Artists']);
  assert.equal(
    run(shader('1', '#F52BB5'), shader('2', '#4F6BFF', 0.3, 0.2, 0.4)),
    'pen-marketing-lint: clean'
  );
  assert.match(
    run(shader('1', '#F52BB5'), shader('2', '#4f6bff', 0.3)).concat(
      run(shader('1', '#4f6bff', 0.3), shader('2', '#4f6bff', 0.3))
    ),
    /repeats between Home and Artists/
  );
  assert.match(
    run(shader('1', '#F52BB5'), shader('2', '#F52BB5', 0.4)),
    /not blue\/purple/
  );
});

test('flags bento cards with unequal size or row/column gaps', () => {
  const card = (id, x, y, w = 200, h = 150) => ({
    id,
    type: 'frame',
    cornerRadius: 20,
    bounds: { x, y, width: w, height: h },
  });
  const grid = cards =>
    frame([
      section('s', [
        {
          id: 'g',
          type: 'frame',
          bounds: { x: 0, y: 0, width: 800, height: 400 },
          children: cards,
        },
      ]),
    ]);
  assert.equal(
    lint(grid([card('a', 0, 0), card('b', 216, 0), card('c', 0, 166)])),
    'pen-marketing-lint: clean'
  );
  assert.match(
    lint(grid([card('a', 0, 0), card('b', 216, 0), card('c', 0, 206)])),
    /grid gap differs: 16px horizontal vs 56px vertical/
  );
  assert.match(
    lint(grid([card('a', 0, 0), card('b', 216, 0), card('c', 0, 166, 260)])),
    /bento cards differ in size/
  );
});

test('flags off-scale spacing, section rhythm and the desktop content edge', () => {
  const sec = (id, y, x = 96) => ({
    id,
    type: 'frame',
    fill: '#000000',
    bounds: { x: 0, y, width: 1440, height: 400 },
    children: [
      {
        id: `${id}c`,
        type: 'frame',
        gap: 20,
        bounds: { x, y, width: 1248, height: 100 },
      },
    ],
  });
  const out = lintRaw(frame([sec('a', 0), sec('b', 528, 92), sec('c', 1000)]));
  assert.match(out, /spacing 20px is off the scale/);
  assert.match(out, /content edge 92px in r\/b/);
  assert.match(out, /section rhythm 72px between b and c/);
  assert.doesNotMatch(out, /section rhythm 128px/);
});

test('flags content that overflows the 1344px right edge', () => {
  const wide = {
    id: 'w',
    type: 'frame',
    fill: '#000000',
    bounds: { x: 0, y: 0, width: 1440, height: 400 },
    children: [
      {
        id: 'row',
        type: 'frame',
        bounds: { x: 96, y: 0, width: 1266, height: 100 },
      },
    ],
  };
  assert.match(
    lintRaw(frame([wide])),
    /content right edge 1362px in r\/w \(max 1344\)/
  );
});

test('flags a drifted homepage H1', () => {
  const home = content => ({
    ...frame([section('s', [text('h', 56, 67, { content })])]),
    name: 'Home',
  });
  assert.match(
    lintRaw(home('Make your work easy to find')),
    /homepage H1 is "Make your work easy to find"/
  );
  assert.doesNotMatch(
    lintRaw(home('Make your work easy to find.')),
    /homepage H1/
  );
});

test('flags fake 3D controls but allows flat pills with a separation shadow', () => {
  const label = text('l', 14, 20, { content: 'For agents' });
  const bevel = box('seg', 120, 32, {
    type: 'frame',
    name: 'For agents',
    fill: {
      type: 'gradient',
      gradientType: 'linear',
      colors: [
        { color: '#FFFFFF33', position: 0 },
        { color: '#FFFFFF0A', position: 1 },
      ],
    },
    children: [label],
  });
  const glass = box('glass', 200, 40, {
    type: 'frame',
    name: 'Audience switch',
    fill: '#FFFFFF0A',
    effect: { type: 'background_blur', radius: 20 },
    children: [label],
  });
  const gloss = box('gloss', 160, 44, {
    type: 'frame',
    name: 'CTA',
    fill: '#F5F5F7',
    children: [label, box('hl', 160, 1, { name: 'Top highlight' })],
  });
  const flat = box('flat', 160, 44, {
    type: 'frame',
    name: 'Primary button',
    fill: '#F5F5F7',
    effect: {
      type: 'shadow',
      shadowType: 'outer',
      color: '#00000066',
      offset: { x: 0, y: 2 },
      blur: 8,
    },
    children: [label],
  });
  const example = box('ex', 160, 44, {
    type: 'frame',
    name: "Don't · bevel example",
    fill: { type: 'gradient', gradientType: 'linear', colors: [] },
    children: [label],
  });
  const out = lint(frame([section('s', [bevel, glass, gloss, flat, example])]));
  assert.match(out, /fake 3D control \(gradient fill\).*For agents \(seg\)/);
  assert.match(
    out,
    /fake 3D control \(glass blur\).*Audience switch \(glass\)/
  );
  assert.match(out, /fake 3D control \(highlight layer\).*CTA \(gloss\)/);
  assert.doesNotMatch(out, /\(flat\)/);
  assert.doesNotMatch(out, /\(ex\)/);
});
