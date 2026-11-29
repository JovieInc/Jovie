// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * B13 guard: a time-boxed admin grant must stop counting the moment it
 * ends. That holds only while every admin read goes through
 * `effectiveIsAdmin`, so a raw `users.isAdmin` read in app code fails here.
 * The expression's behavior is proven against Postgres in
 * `lib/accounts/test-account-grants.test.ts`.
 */
const ROOTS = ['app', 'lib'];
const ALLOWED = new Set([
  'lib/admin/effective-admin.ts',
  // Reads the raw role to refuse time-boxing a permanent admin; grants none.
  'lib/accounts/test-account-grants.ts',
]);
const SOURCE = /\.(?:ts|tsx)$/u;
const TEST = /\.(?:test|spec)\.(?:ts|tsx)$/u;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (SOURCE.test(entry.name) && !TEST.test(entry.name)) out.push(full);
  }
  return out;
}

describe('admin reads', () => {
  it('read admin through effectiveIsAdmin, never users.isAdmin', () => {
    const cwd = process.cwd();
    const offenders = ROOTS.flatMap(root => sourceFiles(path.join(cwd, root)))
      .map(file => path.relative(cwd, file).split(path.sep).join('/'))
      .filter(file => !ALLOWED.has(file))
      .filter(file =>
        /\busers\.isAdmin\b/u.test(readFileSync(path.join(cwd, file), 'utf8'))
      );
    expect(offenders).toEqual([]);
  });
});
