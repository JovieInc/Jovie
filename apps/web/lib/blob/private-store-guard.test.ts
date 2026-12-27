// @vitest-environment node
import { globSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const directPrivateAccess = /\baccess['"`]?\s*:\s*['"`]private['"`]/;

it('requires the verified store or its paired browser client for private access', () => {
  expect(
    directPrivateAccess.test('put(path, file, {"access":\n "private"})')
  ).toBe(true);
  const matches = [];
  for (const entry of globSync('**/*.{ts,tsx,js,jsx,mts,mjs}', {
    cwd: root,
    withFileTypes: true,
    exclude: [
      'node_modules/**',
      'tests/**',
      '**/*.test.*',
      '**/*.spec.*',
      '**/__tests__/**',
      'public/**',
      'coverage/**',
      'dist/**',
      'storybook-static/**',
    ],
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (directPrivateAccess.test(readFileSync(path, 'utf8')))
      matches.push(relative(root, path));
  }
  expect(matches.sort()).toEqual([
    'lib/blob/private-client.ts',
    'lib/blob/private-store.ts',
  ]);
});
