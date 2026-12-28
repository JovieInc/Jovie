import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withWorkflow } from 'workflow/next';

const root = path.dirname(fileURLToPath(import.meta.url));

// Compile imported workflow directives even while execution is disabled.
// JOV-6026: workflow execution remains default-off until signed callback
// commissioning authenticates the transport for this private host.
if (process.env.AGENT_OS_WORKFLOWS_ENABLED === 'true') {
  throw new Error(
    'Ovie workflow execution requires verified callback authentication before activation. Keep AGENT_OS_WORKFLOWS_ENABLED disabled.'
  );
}

/** Own deployment config; never load the artist app's build or route tree. */
export const nextConfig = {
  output: 'standalone',
  turbopack: { root: path.resolve(root, '../..') },
  outputFileTracingRoot: path.resolve(root, '../..'),
  outputFileTracingExcludes: {
    '/*': ['../docs/**', '../../node_modules/**/@jovie/docs/**'],
  },
  outputFileTracingIncludes: {
    '/*': [
      '../eve-pilot/identities/**/instructions.md',
      '../../docs/FEATURE_REGISTRY.md',
      '../web/content/**',
      '../web/lib/chat/knowledge/topics/*.md',
      '../web/package.json',
      '../../turbo.json',
      ...readdirSync(path.resolve(root, '../../docs'), {
        recursive: true,
        withFileTypes: true,
      })
        .filter(entry => entry.isFile())
        .map(entry =>
          path.relative(root, path.join(entry.parentPath, entry.name))
        ),
    ],
  },
  transpilePackages: ['@jovie/ui'],
  serverExternalPackages: ['@statsig/statsig-node-core'],
  poweredByHeader: false,
  typescript: {
    // CI sets NEXT_IGNORE_TYPECHECK=1 only after `pnpm typecheck` has already
    // checked this exact tsconfig, so the build skips its duplicate pass.
    ignoreBuildErrors: !!process.env.NEXT_IGNORE_TYPECHECK,
  },
  experimental: { authInterrupts: true },
  images: { unoptimized: true },
  async redirects() {
    return [
      { source: '/', destination: '/app/ov', permanent: false },
      { source: '/app', destination: 'https://jov.ie/app', permanent: false },
      { source: '/hud-tv', destination: '/hud', permanent: false },
      ...['/app/ov/needs-you', '/app/admin/needs-you'].map(source => ({
        source,
        destination: '/app/ov/inbox',
        permanent: false,
      })),
      ...['/support', '/legal/terms', '/legal/privacy'].map(source => ({
        source,
        destination: `https://jov.ie${source}`,
        permanent: false,
      })),
      {
        source: '/app/dashboard/:path*',
        destination: 'https://jov.ie/app/dashboard/:path*',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/hud/wiki', destination: '/app/admin/wiki' },
        {
          source: '/hud/wiki/:path*',
          destination: '/app/admin/wiki/:path*',
        },
        {
          source: '/hud',
          missing: [
            { type: 'query', key: 'kiosk' },
            { type: 'query', key: 'mode', value: 'kiosk' },
          ],
          destination: '/app/admin/hud',
        },
      ],
      afterFiles: [
        { source: '/app/ov/:path*', destination: '/app/admin/:path*' },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

// The typecheck script only needs Next's route types. Compiling workflows
// (about 6s) writes untyped .js routes under app/.well-known that no checked
// file imports; `next build` in Ovie Build still compiles and validates them.
export default process.env.OVIE_TYPEGEN_ONLY === '1'
  ? nextConfig
  : withWorkflow(nextConfig);
