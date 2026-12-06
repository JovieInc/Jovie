// @vitest-environment node
import { describe, expect, it } from 'vitest';

/**
 * B13 guard: a time-boxed admin grant must stop counting the moment it
 * ends. That holds only while every admin read goes through
 * `effectiveIsAdmin`, so a raw `users.isAdmin` read in app code fails here.
 * The expression's behavior is proven against Postgres in
 * `lib/accounts/test-account-grants.test.ts`.
 */
const ALLOWED = new Set([
  'lib/admin/effective-admin.ts',
  // Reads the raw role to refuse time-boxing a permanent admin; grants none.
  'lib/accounts/test-account-grants.ts',
]);

// The scanned files must be this test's module dependencies: PR CI selects
// tests with `vitest --changed`, which follows the module graph only. A
// directory walk had no edge to the files it guarded, so PR #27179 passed with
// a raw read and its merge group's full suite failed on it. Eager raw imports
// put every scanned file in the graph (a lazy glob does not: its dynamic
// imports are recorded only once called).
const SCANNED = Object.entries(
  import.meta.glob<string>(
    [
      '/app/**/*.{ts,tsx}',
      '/lib/**/*.{ts,tsx}',
      '!**/*.{test,spec}.{ts,tsx}',
      '!**/node_modules/**',
    ],
    { eager: true, query: '?raw', import: 'default' }
  )
).map(([file, source]) => ({ file: file.slice(1), source }));

describe('admin reads', () => {
  it('read admin through effectiveIsAdmin, never users.isAdmin', () => {
    expect(SCANNED.map(({ file }) => file)).toContain(
      'lib/admin/effective-admin.ts'
    );
    const offenders = SCANNED.filter(
      ({ file, source }) =>
        !ALLOWED.has(file) && /\busers\.isAdmin\b/u.test(source)
    ).map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});
