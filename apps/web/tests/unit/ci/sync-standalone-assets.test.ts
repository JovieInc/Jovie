import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { relative, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

type Fixture = {
  app: string;
  write: (name: string, content: string) => void;
};

// Builds a fake build checkout, runs the sync script against it, relocates
// the standalone tree and deletes the checkout, then boots server.js. Any
// module the standalone tree still borrows from the checkout fails to load.
async function syncRelocateAndBoot(
  serverSource: string,
  setup: (fixture: Fixture) => void = () => {}
) {
  const root = mkdtempSync(resolve(tmpdir(), 'visual-standalone-'));
  const app = resolve(root, 'build/apps/web');
  const write = (name: string, content: string) => {
    const file = resolve(app, name);
    mkdirSync(resolve(file, '..'), { recursive: true });
    writeFileSync(file, content);
  };
  try {
    for (const name of [
      'next',
      '@next/env',
      '@swc/helpers',
      '@statsig/statsig-node-core',
      'require-in-the-middle',
      'react',
      'react-dom',
      'scheduler',
    ]) {
      write(
        `node_modules/${name}/package.json`,
        JSON.stringify({
          name,
          version: '1.0.0',
          main: 'index.js',
          ...(name === 'react-dom'
            ? {
                dependencies: { scheduler: '1.0.0' },
                peerDependencies: { react: '*' },
              }
            : {}),
        })
      );
      write(
        `node_modules/${name}/index.js`,
        name === 'react-dom'
          ? "module.exports = require('react').version + ':' + require('scheduler').version;"
          : "module.exports = { version: '1.0.0' };"
      );
    }
    write('public/fixture.txt', 'public asset');
    write('.next/static/fixture.txt', 'static asset');
    write('.next/standalone/apps/web/server.js', serverSource);
    setup({ app, write });
    vi.doMock('node:url', async () => {
      const actual =
        await vi.importActual<typeof import('node:url')>('node:url');
      return {
        ...actual,
        fileURLToPath: (url: string | URL) =>
          String(url).endsWith('/sync-standalone-assets.mjs')
            ? resolve(app, 'scripts/sync-standalone-assets.mjs')
            : actual.fileURLToPath(url),
      };
    });
    vi.doMock('node:module', async () => {
      const actual =
        await vi.importActual<typeof import('node:module')>('node:module');
      return {
        ...actual,
        createRequire: (url: string | URL) =>
          actual.createRequire(
            String(url).endsWith('/sync-standalone-assets.mjs')
              ? resolve(app, 'scripts/sync-standalone-assets.mjs')
              : url
          ),
      };
    });
    await import('../../../scripts/sync-standalone-assets.mjs');
    const relocated = resolve(root, 'runtime');
    cpSync(resolve(app, '.next/standalone'), relocated, { recursive: true });
    rmSync(resolve(root, 'build'), { recursive: true, force: true });
    const boot = spawnSync(
      process.execPath,
      [resolve(relocated, 'apps/web/server.js')],
      {
        encoding: 'utf8',
        env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
      }
    );
    return {
      boot,
      publicFixture: readFileSync(
        resolve(relocated, 'apps/web/public/fixture.txt'),
        'utf8'
      ),
    };
  } finally {
    vi.doUnmock('node:url');
    vi.doUnmock('node:module');
    vi.resetModules();
    rmSync(root, { recursive: true, force: true });
  }
}

it('boots the relocated standalone tree without borrowing React peers from the build checkout', async () => {
  const { boot, publicFixture } = await syncRelocateAndBoot(
    "console.log(require('react').version, require('react-dom'));"
  );
  expect(boot.status, boot.stderr).toBe(0);
  expect(boot.stdout.trim()).toBe('1.0.0 1.0.0:1.0.0');
  expect(publicFixture).toBe('public asset');
});

// Turbopack externalizes some packages under hashed aliases in .next/node_modules
// that symlink into pnpm's store. Materializing the alias copies the package
// without its store siblings, so an eager require of a dependency fails at
// boot: @vercel/oidc 3.8+ requires @vercel/cli-exec at load time (JOV-17307).
// The fixture mirrors pnpm: oidc's store folder links cli-exec, whose own
// store folder holds execa@5, while a hoisted execa@9 must not be picked.
it('hydrates dependencies of hashed oidc aliases from their pnpm store siblings', async () => {
  const alias = '.next/node_modules/@vercel/oidc-0123456789abcdef';
  const { boot } = await syncRelocateAndBoot(
    `console.log(require('./${alias}'));`,
    ({ app, write }) => {
      const pnpm = 'node_modules/.pnpm';
      const oidcStore = `${pnpm}/@vercel+oidc@5.0.2/node_modules`;
      const execStore = `${pnpm}/@vercel+cli-exec@1.1.0/node_modules`;
      const pkg = (dir: string, name: string, body: string, deps = {}) => {
        write(
          `${dir}/package.json`,
          JSON.stringify({
            name,
            version: '1.0.0',
            main: 'index.js',
            dependencies: deps,
          })
        );
        write(`${dir}/index.js`, body);
      };
      const link = (target: string, linkPath: string) => {
        const from = resolve(app, linkPath, '..');
        mkdirSync(from, { recursive: true });
        symlinkSync(
          relative(from, resolve(app, target)),
          resolve(app, linkPath)
        );
      };
      pkg(
        `${oidcStore}/@vercel/oidc`,
        '@vercel/oidc',
        "module.exports = 'oidc:' + require('@vercel/cli-exec');",
        { '@vercel/cli-exec': '1.1.0' }
      );
      pkg(
        `${execStore}/@vercel/cli-exec`,
        '@vercel/cli-exec',
        "module.exports = 'cli-exec:' + require('execa');",
        { execa: '5.1.1' }
      );
      pkg(`${execStore}/execa`, 'execa', "module.exports = 'execa5';");
      pkg(`${pnpm}/node_modules/execa`, 'execa', "throw new Error('hoisted');");
      link(`${execStore}/@vercel/cli-exec`, `${oidcStore}/@vercel/cli-exec`);
      link(`${oidcStore}/@vercel/oidc`, alias);
    }
  );
  expect(boot.status, boot.stderr).toBe(0);
  expect(boot.stdout.trim()).toBe('oidc:cli-exec:execa5');
});

// Five oidc versions ship side by side; each alias must get the cli-exec its
// own version locks (3.8.10 and 4.x lock 1.0.1, 5.x lock 1.1.0). Aliases of
// other packages with missing dependencies (the S3 client, jsdom) are named
// in a warning, never dropped silently.
it('gives each oidc alias version its own locked dependencies and warns about other aliases', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const aliases = {
    old: '.next/node_modules/@vercel/oidc-aaaaaaaaaaaaaaaa',
    new: '.next/node_modules/@vercel/oidc-bbbbbbbbbbbbbbbb',
    other: '.next/node_modules/jsdom-cccccccccccccccc',
  };
  try {
    const { boot } = await syncRelocateAndBoot(
      `console.log(require('./${aliases.old}'), require('./${aliases.new}'));`,
      ({ app, write }) => {
        const pnpm = 'node_modules/.pnpm';
        const pkg = (dir: string, name: string, body: string, deps = {}) => {
          write(
            `${dir}/package.json`,
            JSON.stringify({
              name,
              version: '1.0.0',
              main: 'index.js',
              dependencies: deps,
            })
          );
          write(`${dir}/index.js`, body);
        };
        const link = (target: string, linkPath: string) => {
          const from = resolve(app, linkPath, '..');
          mkdirSync(from, { recursive: true });
          symlinkSync(
            relative(from, resolve(app, target)),
            resolve(app, linkPath)
          );
        };
        for (const [version, execVersion] of [
          ['3.8.10', '1.0.1'],
          ['5.1.0', '1.1.0'],
        ]) {
          const oidcStore = `${pnpm}/@vercel+oidc@${version}/node_modules`;
          const execStore = `${pnpm}/@vercel+cli-exec@${execVersion}/node_modules`;
          pkg(
            `${oidcStore}/@vercel/oidc`,
            '@vercel/oidc',
            `module.exports = '${version}>' + require('@vercel/cli-exec');`,
            { '@vercel/cli-exec': execVersion }
          );
          pkg(
            `${execStore}/@vercel/cli-exec`,
            '@vercel/cli-exec',
            `module.exports = '${execVersion}';`
          );
          link(
            `${execStore}/@vercel/cli-exec`,
            `${oidcStore}/@vercel/cli-exec`
          );
          link(
            `${oidcStore}/@vercel/oidc`,
            version === '3.8.10' ? aliases.old : aliases.new
          );
        }
        const jsdomStore = `${pnpm}/jsdom@30.1.3/node_modules`;
        pkg(`${jsdomStore}/jsdom`, 'jsdom', "require('parse5');", {
          parse5: '8.0.0',
        });
        pkg(`${jsdomStore}/parse5`, 'parse5', "module.exports = 'parse5';");
        link(`${jsdomStore}/jsdom`, aliases.other);
      }
    );
    expect(boot.status, boot.stderr).toBe(0);
    expect(boot.stdout.trim()).toBe('3.8.10>1.0.1 5.1.0>1.1.0');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('jsdom-cccccccccccccccc (1 missing)')
    );
  } finally {
    warn.mockRestore();
  }
});
