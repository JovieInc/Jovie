#!/usr/bin/env node
/** Typecheck fixtures for compile-time design-system enforcement (JOV-18482). */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPECHECK_COMPILER_ENTRYPOINT } from './typecheck-compiler.mjs';
import { runTscProject } from './typecheck-scripts.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TSCONFIG = resolve(
  ROOT,
  'packages/ui/tests/typecheck-design-system-enforcement/tsconfig.json'
);

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const result = runTscProject({
    tscEntrypoint: TYPECHECK_COMPILER_ENTRYPOINT,
    tsconfig: TSCONFIG,
    extraArgs: ['--noEmit'],
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    process.exit(result.status ?? 1);
  }
  console.log('[typecheck-design-system-enforcement] PASS');
}
