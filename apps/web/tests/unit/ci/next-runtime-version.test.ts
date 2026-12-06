import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../..'
);
const rootManifest = JSON.parse(
  readFileSync(resolve(repoRoot, 'package.json'), 'utf8')
) as { pnpm: { patchedDependencies: Record<string, string> } };
const nextPatches = Object.keys(rootManifest.pnpm.patchedDependencies)
  .filter(spec => spec.startsWith('next@'))
  .map(spec => spec.slice('next@'.length));

function isSecureStableVersion(version: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor, patch] = version.split('.').map(Number);
  return major === 16 && (minor > 4 || (minor === 4 && patch >= 5));
}

const nextApps = readdirSync(resolve(repoRoot, 'apps')).flatMap(app => {
  const path = resolve(repoRoot, 'apps', app, 'package.json');
  if (!existsSync(path)) return [];
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  const next = manifest.dependencies?.next;
  return next ? [{ app, path, next }] : [];
});

describe('Next.js security baseline', () => {
  it('discovers the Next applications', () => {
    expect(nextApps.length).toBeGreaterThan(0);
  });

  // Keep the advisory floor from GHSA-673q-mjm6-r5xr,
  // GHSA-2464-fhr4-w9xw and GHSA-p3m5-59mp-jv5r.
  it('keeps one exact patched release above the security floor', () => {
    expect(nextPatches).toHaveLength(1);
    expect(isSecureStableVersion(nextPatches[0])).toBe(true);
    for (const version of [
      '16.3.8',
      '16.4.4',
      '16.4.5-canary.0',
      '17.0.0',
      '17.0.1',
    ]) {
      expect(isSecureStableVersion(version), version).toBe(false);
    }
  });

  for (const { app, path, next } of nextApps) {
    it(`${app} pins and installs the exact patched runtime`, () => {
      expect(next).toBe(nextPatches[0]);
      const appRequire = createRequire(path);
      expect(appRequire('next/package.json').version).toBe(next);
    });
  }

  it('replays ISR Location as one field instead of appending a second', () => {
    const appRequire = createRequire(nextApps[0]?.path ?? import.meta.url);
    const template = readFileSync(
      appRequire.resolve('next/dist/esm/build/templates/app-page-runtime.js'),
      'utf8'
    );
    const cjsTemplate = readFileSync(
      appRequire.resolve('next/dist/build/templates/app-page-runtime.js'),
      'utf8'
    );
    const guard =
      "key.toLowerCase() === 'location' || key.toLowerCase() === 'x-nextjs-stale-time'";

    for (const source of [template, cjsTemplate]) {
      expect(source).toContain(guard);
      const guardAt = source.indexOf(guard);
      expect(source.slice(guardAt, guardAt + 400)).toContain(
        'res.setHeader(key, value);'
      );
    }
  });
});
