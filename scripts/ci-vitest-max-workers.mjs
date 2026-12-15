#!/usr/bin/env node
/** Print safe --maxWorkers for hosted Vitest (stdout: integer). */
import { ciVitestMaxWorkers } from './lib/ci-vitest-workers.mjs';

const runnerRamMb = Number.parseInt(
  process.env.CI_VITEST_RUNNER_RAM_MB ?? '',
  10
);
console.log(
  ciVitestMaxWorkers(
    Number.isInteger(runnerRamMb) && runnerRamMb > 0 ? { runnerRamMb } : {}
  )
);
