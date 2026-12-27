import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

// A production route can tree-shake an entire surface. Import every export
// from the real modules into a separate Next entry so absence is a failure.
// Disable minification only here. Inlining otherwise moves cache calls from
// independent hooks (useProfileChatFollowUps) into opted-out callers.
export function buildCompilerOutput(webRoot: string, files: string[]) {
  const cache = path.join(webRoot, '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(path.join(cache, 'compiler-output-'));
  try {
    const app = path.join(root, 'app');
    mkdirSync(app);
    const config = {
      reactCompiler: true,
      experimental: {
        turbopackRustReactCompiler: true,
        turbopackMinify: false,
      },
      turbopack: { root: path.resolve(webRoot, '../..') },
      transpilePackages: ['@jovie/ui'],
    };
    writeFileSync(
      path.join(root, 'next.config.js'),
      'module.exports = ' + JSON.stringify(config)
    );
    writeFileSync(
      path.join(root, 'tsconfig.json'),
      JSON.stringify({ extends: '../../tsconfig.json' })
    );
    writeFileSync(
      path.join(app, 'layout.jsx'),
      'export default function Layout({children}) {return <html><body>{children}</body></html>}'
    );
    const modules = files.map((file, index) => ({
      id: 'surface' + index,
      source: path.relative(app, file).split(path.sep).join('/'),
    }));
    writeFileSync(
      path.join(app, 'page.jsx'),
      [
        "'use client';",
        ...modules.map(
          ({ id, source }) =>
            `import * as ${id} from ${JSON.stringify(source)};`
        ),
        `globalThis.surfaces = [${modules.map(m => m.id).join(',')}];`,
        'export default function Page(){return null}',
      ].join('\n')
    );
    execFileSync(
      process.execPath,
      [
        require.resolve('next/dist/bin/next'),
        'build',
        '--turbopack',
        '--experimental-build-mode',
        'compile',
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      }
    );
    const chunks = path.join(root, '.next/static/chunks');
    return readdirSync(chunks)
      .filter(file => file.endsWith('.js'))
      .map(file => readFileSync(path.join(chunks, file), 'utf8'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
