import { readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const requireFromTsx = createRequire(import.meta.resolve('tsx'));
const esbuild = requireFromTsx('esbuild');
const appDir = fileURLToPath(new URL('../', import.meta.url));
const watch = process.argv.includes('--watch');
const icons = (await readdir(new URL('../public/icons/', import.meta.url)))
  .filter(name => name.endsWith('.png'))
  .sort()
  .map(name => ({
    in: `public/icons/${name}`,
    out: `icons/${name.slice(0, -4)}`,
  }));

const common = {
  absWorkingDir: appDir,
  bundle: true,
  outdir: 'dist',
  platform: 'browser',
  target: 'es2022',
  logLevel: watch ? 'info' : 'warning',
};
const builds = [
  {
    ...common,
    format: 'esm',
    entryPoints: [
      { in: 'src/background.ts', out: 'background' },
      { in: 'src/sidepanel.ts', out: 'sidepanel' },
      { in: 'public/manifest.json', out: 'manifest' },
      { in: 'public/sidepanel.html', out: 'sidepanel' },
      { in: 'src/system-b-tokens.css', out: 'system-b-tokens' },
      { in: 'src/styles.css', out: 'styles' },
      ...icons,
    ],
    loader: {
      '.json': 'copy',
      '.html': 'copy',
      '.css': 'copy',
      '.png': 'copy',
    },
  },
  {
    ...common,
    format: 'iife',
    entryPoints: { content: 'src/content.ts' },
  },
];

await rm(new URL('../dist/', import.meta.url), {
  recursive: true,
  force: true,
});

if (watch) {
  const contexts = await Promise.all(
    builds.map(options => esbuild.context(options))
  );
  await Promise.all(contexts.map(context => context.watch()));
} else {
  await Promise.all(builds.map(options => esbuild.build(options)));
}
