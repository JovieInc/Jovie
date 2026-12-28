import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The approved empty screens share one cool lamp. The first build painted them
// in plain white, which read as neutral gray beside the drawings.
test('the iPhone empty screens are lit by the shared lamp, never plain white', () => {
  const source = readFileSync(
    'apps/ios/Jovie/DesignSystem/JovieEmptyState.swift',
    'utf8'
  );
  const white = source.split('\n').filter(line => /\.white\b/.test(line));
  assert.deepEqual(white, []);
  assert.match(source, /JovieColor\.emptyScreenLamp/);
});
