import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const aliasDir = (name: string) =>
  fileURLToPath(new URL(`../npm-aliases/${name}`, import.meta.url));
const cliPackage = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

/** Installs the alias next to a stand-in `@jovie/cli` that echoes its argv. */
function runAlias(name: string, args: string[], withCli = true) {
  const root = mkdtempSync(join(tmpdir(), `${name}-`));
  cpSync(aliasDir(name), join(root, 'node_modules', name), { recursive: true });
  if (withCli) {
    const cli = join(root, 'node_modules', '@jovie', 'cli');
    mkdirSync(join(cli, 'dist'), { recursive: true });
    writeFileSync(
      join(cli, 'package.json'),
      JSON.stringify({
        name: '@jovie/cli',
        type: 'module',
        exports: { '.': { import: './dist/index.js' } },
      })
    );
    writeFileSync(join(cli, 'dist', 'index.js'), 'export {};\n');
    writeFileSync(
      join(cli, 'dist', 'cli.js'),
      'console.log(JSON.stringify(process.argv.slice(1)));\n'
    );
  }
  const bin = join(root, 'node_modules', name, 'bin.mjs');
  return {
    root,
    run: () =>
      execFileSync(process.execPath, [bin, ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
      }),
  };
}

describe('npm alias packages', () => {
  it.each([
    ['jovie', []],
    ['jovie-cli', []],
    ['jovie-mcp', ['mcp']],
  ])('%s runs @jovie/cli with the right arguments', (name, prefix) => {
    const { root, run } = runAlias(name, ['--json']);
    const [entry, ...args] = JSON.parse(run());
    expect(realpathSync(entry)).toBe(
      realpathSync(
        join(root, 'node_modules', '@jovie', 'cli', 'dist', 'cli.js')
      )
    );
    expect(args).toEqual([...prefix, '--json']);
  });

  it.each(['jovie', 'jovie-cli', 'jovie-mcp'])(
    '%s says how to install @jovie/cli when it is missing',
    name => {
      const { run } = runAlias(name, [], false);
      expect(run).toThrow(/npm install -g @jovie\/cli/);
    }
  );

  it.each(['jovie', 'jovie-cli', 'jovie-mcp'])(
    '%s depends on @jovie/cli and matches its Node floor',
    name => {
      const pkg = JSON.parse(
        readFileSync(join(aliasDir(name), 'package.json'), 'utf8')
      );
      expect(pkg.name).toBe(name);
      expect(pkg.bin).toEqual({ [name]: 'bin.mjs' });
      expect(Object.keys(pkg.dependencies)).toEqual(['@jovie/cli']);
      expect(pkg.engines).toEqual(cliPackage.engines);
    }
  );
});
