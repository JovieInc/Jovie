import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('requires E2E tests to capture homepage intent through the browser UI', () => {
  const root = resolve(process.cwd(), 'tests/e2e');
  const intentKey = /\b(?:jovie_homepage_intents?|HOMEPAGE_INTENTS?_KEY)\b/;
  const storageWrite = /\b(?:setItem\s*\(|localStorage\s*:)/;
  const intentWriter = /\bpersistHomepageIntent\b/;
  const seededFiles = readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })
    .filter(entry => entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name))
    .filter(path => {
      const source = readFileSync(path, 'utf8');
      return (
        intentWriter.test(source) ||
        (intentKey.test(source) && storageWrite.test(source))
      );
    });

  expect(
    seededFiles,
    'Homepage intent must come from a real UI submission'
  ).toEqual([]);
});
