import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { syntheticBrowser } from '../../../../../scripts/lib/synthetic-browser.cjs';

it('marks a script browser as automated and keeps its other options', () => {
  expect(
    syntheticBrowser({ colorScheme: 'dark', extraHTTPHeaders: { a: 'b' } })
  ).toEqual({
    colorScheme: 'dark',
    extraHTTPHeaders: { a: 'b', 'x-synthetic-monitoring': 'playwright' },
  });
});

it('leaves a browser that stays on this machine alone', () => {
  const local = { baseURL: 'http://localhost:6006' };
  expect(syntheticBrowser(local)).toBe(local);
});

it('opens changelog pictures through the helper', () => {
  const source = readFileSync(
    resolve(__dirname, '../../../scripts/capture-changelog-pictures.mjs'),
    'utf8'
  );
  expect(source).toMatch(/browser\.newPage\(\s*syntheticBrowser\(/);
});
