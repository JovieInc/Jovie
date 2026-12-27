import { defineConfig } from 'vitest/config';
import base from '../../../vitest.config.ci.mts';
export default defineConfig({
  resolve: base.resolve,
  test: {
    environment: 'node',
    include: ['tests/e2e/signup/machine.test.ts'],
    passWithNoTests: false,
  },
});
