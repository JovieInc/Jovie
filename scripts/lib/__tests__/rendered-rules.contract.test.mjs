import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  faultKey,
  faultMessage,
  judgePage,
  newFaults,
  RULES,
} from '../rendered-rules.mjs';
import { REPLAY } from '../rendered-rules.replay.mjs';

const CLEAR = [0, 0, 0, 0];
/** Plain facts as the browser would report them, from nested boxes. */
function facts(...boxes) {
  const list = [];
  const visit = ({ kids = [], ...box }, parent) => {
    const id = list.length;
    list.push({
      id,
      parent,
      tag: 'div',
      role: '',
      name: '',
      x: 0,
      y: 0,
      w: 200,
      h: 40,
      fill: CLEAR,
      picture: false,
      edge: false,
      shadow: false,
      opacity: 1,
      text: '',
      menu: false,
      acts: false,
      field: false,
      chosen: false,
      media: false,
      status: false,
      sidebar: false,
      layer: false,
      row: false,
      ...box,
    });
    for (const kid of kids) visit(kid, id);
  };
  visit({ w: 1440, h: 900, fill: [10, 11, 13, 1], kids: boxes }, -1);
  return list;
}
const rules = (...boxes) => judgePage(facts(...boxes)).map(fault => fault.rule);
const inSidebar = box => ({ sidebar: true, w: 228, h: 800, kids: [box] });
const DARK = [27, 28, 32, 1];

test('sidebar rows are quiet at rest; the picture card keeps its picture, not a border', () => {
  for (const paint of [{ fill: DARK }, { edge: true }, { shadow: true }])
    assert.deepEqual(rules(inSidebar({ text: 'Confirm it’s you', ...paint })), [
      'quiet-at-rest',
    ]);
  assert.deepEqual(rules(inSidebar({ text: 'Home' })), []);
  assert.deepEqual(rules(inSidebar({ fill: DARK, chosen: true })), []);
  assert.deepEqual(
    rules(inSidebar({ fill: DARK, kids: [{ field: true, w: 180 }] })),
    []
  );
  assert.deepEqual(
    rules({ text: 'A card in the page', fill: DARK, edge: true }),
    []
  );
  const news = {
    fill: DARK,
    h: 160,
    kids: [
      { picture: true, h: 160 },
      { text: 'Read update', fill: DARK, w: 180 },
    ],
  };
  assert.deepEqual(rules(inSidebar(news)), []);
  assert.deepEqual(rules(inSidebar({ ...news, edge: true })), [
    'quiet-at-rest',
  ]);
});

test('row menus wait for the pointer', () => {
  const row = opacity => ({
    row: true,
    text: 'Task',
    kids: [{ menu: true, w: 24, opacity }],
  });
  assert.deepEqual(rules({ kids: [row(1), row(1), row(1)] }), [
    'row-menu-on-hover',
  ]);
  assert.deepEqual(rules({ kids: [row(1), row(0), row(0)] }), []);
});

test('empty sections and mostly empty facts are named once', () => {
  const words = (...lines) => lines.map(text => ({ text }));
  const other = { kids: words('Release date', 'March 4') };
  const empty = { kids: words('Documents', 'No documents yet.') };
  assert.deepEqual(rules({ kids: [other, empty] }), ['empty-section']);
  assert.deepEqual(
    rules({
      kids: [other, { kids: [...empty.kids, { acts: true, text: 'Add' }] }],
    }),
    []
  );
  const list = (...values) => ({
    tag: 'dl',
    kids: values.map(text => ({ tag: 'dd', text })),
  });
  assert.deepEqual(rules(list('1 open', '0 found', 'Not connected')), [
    'mostly-empty-facts',
  ]);
  assert.deepEqual(rules(list('243', '148', '0 left')), []);
  assert.deepEqual(rules(list('0', '0')), []);
});

test('a status keeps its colour, decoration does not', () => {
  const orange = { w: 100, h: 40, fill: [232, 118, 45, 1] };
  assert.deepEqual(rules(orange), ['accent-hue']);
  assert.deepEqual(rules({ ...orange, status: true }), []);
  assert.deepEqual(rules({ ...orange, fill: [109, 92, 246, 1] }), []);
  assert.deepEqual(rules({ ...orange, fill: [200, 200, 205, 1] }), []);
});

test('only faults beyond the recorded ones count, and the message names the rule', () => {
  const faults = judgePage(facts({ text: 'signal timed out' }));
  const key = faultKey(faults[0]);
  assert.equal(key, 'inside-words: signal timed out');
  assert.deepEqual(newFaults(faults, [key]), []);
  assert.equal(newFaults([...faults, ...faults], [key]).length, 1);
  // Fixing one fault and adding another elsewhere is still a new fault.
  assert.equal(newFaults(faults, ['inside-words: attested']).length, 1);
  assert.match(
    faultMessage('Checkout', faults),
    /Checkout: 1 .*\n- signal timed out: says/
  );
});

test('every rule has a replayed catch with a wrong and a right version', () => {
  assert.deepEqual(
    new Set(REPLAY.map(item => item.rule)),
    new Set(Object.keys(RULES))
  );
  for (const { bad, good } of REPLAY) assert.notEqual(bad, good);
});

test('only three known screens are measured without blocking', () => {
  const spec = readFileSync(
    new URL(
      '../../../apps/web/tests/e2e/storybook-rendered-rules.spec.ts',
      import.meta.url
    ),
    'utf8'
  );
  const list = spec.match(/const STILL_MEASURED = \[([^\]]*)\]/)?.[1] ?? '';
  const names = [...list.matchAll(/'([^']+)'/g)].map(match => match[1]);
  // JOV-18260 clears these. Fix the screen and delete its name, never add one.
  for (const name of names)
    assert.ok(
      [
        'sidebar, setup unfinished',
        'release panel',
        'release panel, empty',
      ].includes(name),
      name
    );
});
