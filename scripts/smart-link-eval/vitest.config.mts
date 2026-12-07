/**
 * Runs the smart link eval harness with apps/web module resolution, so the
 * engine's own `@/` imports and packages resolve exactly as in its unit tests.
 * Used only by scripts/smart-link-eval/run.mjs (JOV-16519).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = fs.realpathSync(path.resolve(here, '../../apps/web'));

export default defineConfig({
  root: webRoot,
  server: { fs: { allow: [webRoot, here], strict: false } },
  test: {
    dir: here,
    include: ['**/harness.eval.ts'],
    environment: 'node',
    setupFiles: [],
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 600_000,
    hookTimeout: 60_000,
    globals: false,
    env: { NODE_ENV: 'test' },
  },
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${webRoot}/` },
      {
        find: /^server-only$/,
        replacement: path.join(here, 'server-only-stub.mjs'),
      },
    ],
  },
});
