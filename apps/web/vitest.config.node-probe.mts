/**
 * One-off node-environment verification for candidate *.test.ts files before
 * they are added to tests/node-environment-files.json. No jsdom projects.
 */
import baseConfig from './vitest.config.fast.mts';

export default {
  ...baseConfig,
  test: {
    ...baseConfig.test,
    environment: 'node',
    projects: undefined,
    include: ['**/*.test.ts'],
    exclude: [...(baseConfig.test?.exclude ?? []), '**/*.test.tsx'],
  },
};
