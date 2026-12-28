import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localPage } from './browser.mjs';
import { plan, retry } from './routing.mjs';

const input = 'storybook-input.spec.ts';
const sheet = 'storybook-sheet.spec.ts';
const unknown = 'storybook-future.spec.ts';

test('only measured specs go to Blood; unknown and unsupported go directly to Chromium', () => {
  const files = [
    input,
    unknown,
    'storybook-elevation.spec.ts',
    'storybook-scoped-theme.spec.ts',
  ];
  assert.deepEqual(plan(files, []), { early: [input], direct: files.slice(1) });
  assert.deepEqual(plan(files, [unknown]), { early: [], direct: [unknown] });
  assert.throws(() => plan(files, [sheet]));
});

test('every inconclusive file is replayed, including nested failures and missing results', () => {
  const suite = (file, status) => ({
    file,
    specs: [],
    suites: [
      { specs: [{ tests: [{ status: 'expected', results: [{ status }] }] }] },
    ],
  });
  const pass = suite(input, 'passed');
  for (const status of ['failed', 'timedOut', 'skipped', 'interrupted']) {
    assert.deepEqual(
      [
        ...retry(
          [input, sheet],
          { errors: [], suites: [pass, suite(sheet, status)] },
          1
        ),
      ],
      [[sheet, status]]
    );
  }
  assert.equal(
    retry([input, sheet], { errors: [], suites: [pass] }, 0).get(sheet),
    'missing'
  );
  assert.equal(
    retry([input], { errors: [], suites: [pass] }, 1).get(input),
    'runner-error'
  );
  assert.equal(
    retry([input], { errors: ['crash'], suites: [pass] }, 0).get(input),
    'runner-error'
  );
  assert.equal(retry([input], { errors: [], suites: [pass] }, 0).size, 0);
});

test('exclude production, remote hosts, credentials and the CDP port', () => {
  assert.equal(
    localPage('http://localhost:6006/iframe.html').hostname,
    '127.0.0.1'
  );
  for (const url of [
    'https://jov.ie',
    'http://example.org:6006',
    'http://user@localhost:6006',
    'http://localhost:9222',
    'file:///tmp/example',
  ]) {
    assert.throws(() => localPage(url));
  }
});
