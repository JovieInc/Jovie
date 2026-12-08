import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: [
      fileURLToPath(
        new URL('../../scripts/lib/test-network-setup.mjs', import.meta.url)
      ),
    ],
    exclude: ['**/node_modules/**', '**/*.live.test.ts'],
    environment: 'jsdom',
    include: ['**/*.test.ts'],
  },
});
