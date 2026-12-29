import { resolve } from 'node:path';
import { build } from 'vite';

const fixture = file => resolve('tests/e2e/signup', file);
const result = await build({
  publicDir: false,
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'server-actions',
      enforce: 'pre',
      load(id) {
        if (
          /\/dashboard\/(tour-dates|releases)\/actions.ts$|\/lib\/chat\/own-graph-artists.ts$|\/lib\/releases\/release-matrix-loader.ts$/.test(
            id
          )
        )
          return 'module.exports = new Proxy({}, {get:(_,name)=>()=>{throw Error(String(name))}})';
      },
    },
  ],
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      ...[
        'next/navigation',
        '@/lib/analytics',
        '@/app/onboarding/actions/upgrade-offer',
      ].map(id => ({
        find: new RegExp('^' + id + '$'),
        replacement: fixture('services.ts'),
      })),
      { find: '@/features', replacement: resolve('components/features') },
      { find: '@/atoms', replacement: resolve('components/atoms') },
      { find: '@/organisms', replacement: resolve('components/organisms') },
      { find: '@/molecules', replacement: resolve('components/molecules') },
      { find: '@', replacement: resolve('.') },
    ],
  },
  build: {
    write: false,
    minify: true,
    reportCompressedSize: false,
    lib: {
      entry: fixture('entry.tsx'),
      name: 'Signup',
      formats: ['iife'],
      fileName: () => 'signup.js',
      cssFileName: 'signup',
    },
  },
});

// Serve only the test bundle. All service requests are intercepted by Playwright.
const { createServer } = await import('node:http');
const files = new Map();
for (const bundle of [result].flat()) {
  for (const item of bundle.output) {
    if (item.fileName === 'signup.js' || item.fileName === 'signup.css') {
      files.set(
        '/' + item.fileName,
        item.type === 'chunk' ? item.code : item.source
      );
    }
  }
}
if (files.size !== 2) throw Error('Missing signup script or styles');
createServer((req, res) => {
  const asset = files.get(req.url);
  res.setHeader(
    'Content-Type',
    asset
      ? req.url.endsWith('.js')
        ? 'text/javascript'
        : 'text/css'
      : 'text/html; charset=utf-8'
  );
  res.end(
    asset ??
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/signup.css"><div id="root"></div><script src="/signup.js"></script>'
  );
}).listen(4178, '127.0.0.1', () => process.send?.('ready'));
