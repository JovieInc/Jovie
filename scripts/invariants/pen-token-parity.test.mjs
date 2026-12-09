import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  checkPaths,
  colorsEqual,
  comparePenTokens,
  desiredVariables,
  parseColor,
  resolveThemedValue,
  serializeDesired,
  toExportDocument,
  variableEntries,
} from './pen-token-parity.mjs';

const root = join(import.meta.dirname, '../..');

test('#A8B0C31A matches the token rgba alpha rounded to two decimals', () => {
  assert.equal(colorsEqual('#A8B0C31A', 'rgba(168, 176, 195, 0.1)'), true);
  assert.equal(colorsEqual('#030406', '#030406'), true);
  assert.equal(colorsEqual('#030406', '#131417'), false);
  assert.deepEqual(parseColor('#abc'), parseColor('#aabbcc'));
});

test('a light-first theme list still resolves the dark value', () => {
  const doc = {
    variables: {
      'atom-surface-canvas': {
        type: 'color',
        value: [
          { value: '#ffffff', theme: { mode: 'light' } },
          { value: '#030406', theme: { mode: 'dark' } },
        ],
      },
    },
  };
  const [entry] = variableEntries(doc);
  assert.equal(entry.modes.dark, '#030406');
  assert.equal(entry.modes.light, '#ffffff');
  assert.equal(
    resolveThemedValue(
      [
        { value: '#ffffff', theme: { mode: 'light' } },
        { value: '#030406', theme: { mode: 'dark' } },
      ],
      { mode: 'dark' }
    ),
    '#030406'
  );
  const exported = toExportDocument(doc);
  assert.equal(exported.coverage, 'full');
  assert.equal(exported.primaryMode, 'dark');
});

const tokens = JSON.parse(
  readFileSync(join(root, 'design.tokens.json'), 'utf8')
);
const aliases = JSON.parse(
  readFileSync(join(root, 'docs/pen-stills/pen-variable-aliases.json'), 'utf8')
).aliases;
const desired = desiredVariables(tokens, aliases);
const seed = JSON.parse(
  readFileSync(join(root, 'docs/pen-stills/pen-variables.json'), 'utf8')
);
const minimum = { exported: seed.variables.length, desired: desired.length };

test('the committed export meets the coverage floor', () => {
  const result = checkPaths(root);
  assert.deepEqual(result.findings, []);
  assert.equal(result.grew, false);
  assert.ok(result.coverage.exported > 0);
  const docs = readFileSync(
    join(root, 'docs/pen-stills/PEN_VARIABLES.md'),
    'utf8'
  );
  assert.match(docs, /Be found\. Be understood\./);
  assert.doesNotMatch(docs, /Daniel Kang|Haruki|payroll/i);
});

test('dropping a mapped variable fails the coverage floor', () => {
  const doc = { ...seed, variables: seed.variables.slice(1) };
  assert.deepEqual(
    comparePenTokens(doc, desired, minimum).findings.map(f => f.id),
    ['coverage']
  );
});

test('changed color and numeric values both fail parity', () => {
  const color = {
    name: 'atom-surface-canvas',
    type: 'color',
    modes: { dark: '#ffffff' },
  };
  const size = { name: 'logo-splash', type: 'number', modes: { dark: 31 } };
  const doc = { ...seed, variables: [...seed.variables.slice(1), color, size] };
  assert.deepEqual(
    comparePenTokens(doc, desired, minimum).findings.map(f => f.id),
    ['value:atom-surface-canvas:dark', 'value:logo-splash:dark']
  );
});

test('regenerating from unchanged tokens clears a stale desired export', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'pen-parity-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const docs = join(fixture, 'docs', 'pen-stills');
  mkdirSync(docs, { recursive: true });
  cpSync(join(root, 'design.tokens.json'), join(fixture, 'design.tokens.json'));
  for (const name of [
    'pen-variable-aliases.json',
    'pen-variable-baseline.json',
    'pen-variables.json',
    'pen-variables.desired.json',
  ]) {
    cpSync(join(root, 'docs', 'pen-stills', name), join(docs, name));
  }
  const path = join(docs, 'pen-variables.desired.json');
  assert.equal(readFileSync(path, 'utf8'), serializeDesired(desired));
  writeFileSync(path, '{}');
  assert.deepEqual(
    checkPaths(fixture).findings.map(f => f.id),
    ['stale-desired']
  );
  writeFileSync(path, serializeDesired(desired));
  assert.deepEqual(checkPaths(fixture).findings, []);
  const names = new Set(desired.map(variable => variable.name));
  for (const name of [
    'atom-surface-glass',
    'space-1',
    'text-sm',
    'radius-pill',
    'logo-splash',
  ]) {
    assert.ok(names.has(name), name);
  }
});
