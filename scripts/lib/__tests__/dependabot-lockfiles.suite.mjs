import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

describe('Dependabot lockfile contract', () => {
  it.each([
    'pnpm-lock.yaml',
    'apps/eve-pilot/pnpm-lock.yaml',
    'scripts/security/deepsec/package-lock.json',
  ])('excludes tar versions affected by GHSA-ffhw-4r4q-5cwv from %s', path => {
    const source = readFileSync(resolve(REPO_ROOT, path), 'utf8');
    const pnpm = path.endsWith('.yaml');
    const { packages } =
      /** @type {{ packages: Record<string, { version?: string }> }} */ (
        pnpm ? load(source) : JSON.parse(source)
      );
    const versions = pnpm
      ? Object.keys(packages)
          .filter(key => key.startsWith('tar@'))
          .map(key => key.slice('tar@'.length).split('(')[0])
      : Object.entries(packages)
          .filter(([key]) => /(?:^|\/)node_modules\/tar$/.test(key))
          .map(([, entry]) => entry.version);

    for (const version of versions) {
      expect(
        Number(version.split('.')[0]),
        `tar@${version}`
      ).toBeGreaterThanOrEqual(8);
      expect(version).not.toMatch(/^8\.0\.0-/);
    }
  });

  it('keeps the standalone scanner undici override compatible with npm ci', () => {
    const directory = resolve(REPO_ROOT, 'scripts/security/deepsec');
    const manifest = JSON.parse(
      readFileSync(resolve(directory, 'package.json'), 'utf8')
    );
    const lockfile = JSON.parse(
      readFileSync(resolve(directory, 'package-lock.json'), 'utf8')
    );
    expect(manifest.overrides['undici@^7.16.0']).toBe(
      lockfile.packages['node_modules/undici'].version
    );
  });
});
