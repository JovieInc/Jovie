import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageFile = (path: string) =>
  readFileSync(join(packageRoot, path), 'utf8');

const source = packageFile('hermes-plugin/__init__.py');
const manifest = packageFile('hermes-plugin/plugin.yaml');

describe('Hermes plugin', () => {
  it('declares the one tool it registers', () => {
    const registered = [
      ...source.matchAll(/@plugin\.tool\([^)]*\)\ndef (\w+)\(/g),
    ].map(match => match[1]);

    expect(registered).toEqual(['jovie_resolve_music']);
    expect(source.match(/@plugin\./g)).toHaveLength(1);
    expect(manifest).toMatch(/provides_tools:\n {2}- jovie_resolve_music\n$/);
  });

  it('imports Hermes only through its public SDK', () => {
    const imports = [...source.matchAll(/^(?:from|import) (\S+)/gm)].map(
      match => match[1]
    );

    expect(imports).toEqual(['typing', 'hermes_sdk']);
  });

  it('calls only the public music resolver', () => {
    expect(source.match(/https?:\/\/[^\s"']+/g)).toEqual([
      'https://jov.ie/api/v1/music/resolve',
    ]);
  });

  it('carries the package license, because Hermes installs the folder alone', () => {
    expect(manifest).toContain('license: Apache-2.0');
    expect(packageFile('hermes-plugin/LICENSE')).toBe(packageFile('LICENSE'));
  });

  it('stays out of the npm package', () => {
    const { files } = JSON.parse(packageFile('package.json')) as {
      files: string[];
    };

    expect(files).toEqual(['dist', 'README.md', 'LICENSE']);
    expect(readdirSync(join(packageRoot, 'src'))).not.toContain(
      'hermes-plugin'
    );
  });
});
