import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkCount } from './countdown.mjs';

test('accepts the remaining time including a minute rollover but not a stale or malformed clock', () => {
  const target = new Date('2031-05-01T00:00:00Z');
  const now = Date.parse('2031-04-21T00:00:15Z');
  checkCount('9D23H59M', target, now);
  checkCount('10D0H0M', target, now);
  for (const wrong of [
    '9D23H58M',
    '9D24H0M',
    '10D0H1M',
    '23H59M',
    '9D23H60M',
    '',
  ]) {
    assert.throws(() => checkCount(wrong, target, now));
  }
  assert.throws(() => checkCount('1D0H0M', target, target.getTime()));
});

test('only the manual guarded journey can publish both countdown pictures', () => {
  const workflow = readFileSync(
    new URL(
      '../../.github/workflows/staging-release-pictures.yml',
      import.meta.url
    ),
    'utf8'
  );
  assert.match(workflow, /on:\n  workflow_dispatch:/);
  assert.match(
    workflow,
    /options: \[staging-releases, live-first-customer, live-countdown\]/
  );
  assert.match(
    workflow,
    /guard-playwright-artifacts\.mjs --run -- \\\s+node scripts\/golden-path-walk\/countdown\.mjs/
  );
  assert.match(workflow, /countdown\/\{countdown-390,countdown-1440\}\.png/);
  assert.match(
    workflow,
    /upload-safe-playwright-artifact\s+if: success\(\) && inputs.journey == 'live-countdown'/
  );
});
