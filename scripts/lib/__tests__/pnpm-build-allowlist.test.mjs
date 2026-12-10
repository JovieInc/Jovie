import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../../..');
const pnpmVirtualStore = join(repo, 'node_modules/.pnpm');
const BUILD_SCRIPTS = ['preinstall', 'install', 'postinstall'];

/**
 * Install hooks are arbitrary code execution at install time, on every machine
 * and CI runner. `pnpm.onlyBuiltDependencies` turns that from "every
 * dependency may run one" into a reviewed allowlist; this guard keeps the two
 * sides honest so a new transitive dependency cannot start running hooks.
 */

/** Every package present in the virtual store, with its build hooks. */
function installed() {
  /** @type {Map<string, string[]>} */
  const packages = new Map();
  for (const entry of readdirSync(pnpmVirtualStore, {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory()) continue;
    const entryModules = join(pnpmVirtualStore, entry.name, 'node_modules');
    if (!existsSync(entryModules)) continue;
    for (const name of readdirSync(entryModules)) {
      const candidates = name.startsWith('@')
        ? readdirSync(join(entryModules, name)).map(sub =>
            join(entryModules, name, sub)
          )
        : [join(entryModules, name)];
      for (const dir of candidates) {
        const manifest = join(dir, 'package.json');
        if (!existsSync(manifest)) continue;
        const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
        if (!pkg.name) continue;
        packages.set(
          pkg.name,
          BUILD_SCRIPTS.filter(script => pkg.scripts?.[script])
        );
      }
    }
  }
  return packages;
}

function allowlist() {
  const root = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  return new Set(root.pnpm?.onlyBuiltDependencies ?? []);
}

describe('pnpm build allowlist', () => {
  it('declares an allowlist instead of letting every dependency build', () => {
    const names = allowlist();
    expect(names.size).toBeGreaterThan(0);
    expect(names.has('esbuild')).toBe(true);
  });

  it('lists no package that is not installed', () => {
    const packages = installed();
    const missing = [...allowlist()].filter(name => !packages.has(name));
    expect(missing).toEqual([]);
  });

  it('lets every installed build script run', () => {
    const names = allowlist();
    const unlisted = [...installed()]
      .filter(([, hooks]) => hooks.length > 0)
      .map(([name]) => name)
      .filter(name => !names.has(name));
    expect(unlisted).toEqual([]);
  });
});
