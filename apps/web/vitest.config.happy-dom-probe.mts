/**
 * Verify happy-dom compatibility before listing files in
 * tests/happy-dom-environment-files.json.
 */
import baseConfig from './vitest.config.fast.mts';

export default {
  ...baseConfig,
  test: {
    ...baseConfig.test,
    environment: 'happy-dom',
    projects: undefined,
    include: ['**/*.test.ts', '**/*.test.tsx'],
    exclude: baseConfig.test?.exclude,
  },
};
