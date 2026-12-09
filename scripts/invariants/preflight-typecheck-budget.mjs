#!/usr/bin/env node
/**
 * JOV-16988 structural gate: agent preflight must not fan out multi-GiB tsc.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_HEAVY_TYPECHECK_CONCURRENCY,
  PREFLIGHT_TYPECHECK_BUDGET_SCHEMA,
} from '../lib/preflight-typecheck-budget.mjs';

export const PREFLIGHT_TYPECHECK_INVARIANT = 'JOV-INV-041';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function main() {
  const preflight = readFileSync(
    resolve(ROOT, 'scripts/preflight-changed.mjs'),
    'utf8'
  );
  const errors = [];

  if (!preflight.includes('resolvePreflightPhaseConcurrency')) {
    errors.push(
      'preflight-changed.mjs must call resolvePreflightPhaseConcurrency'
    );
  }
  if (
    /Promise\.all\(Array\.from\(\{ length: CONCURRENCY \}, worker\)\)/.test(
      preflight
    )
  ) {
    errors.push(
      'preflight phase runner must not use fixed CONCURRENCY when heavy tsc is present'
    );
  }
  if (!preflight.includes('thorough: args.thorough')) {
    errors.push('preflight must pass thorough into typecheckTargets');
  }
  const typecheckLib = readFileSync(
    resolve(ROOT, 'scripts/lib/preflight-typecheck.mjs'),
    'utf8'
  );
  if (!typecheckLib.includes('thorough')) {
    errors.push(
      'scripts/lib/preflight-typecheck.mjs must implement thorough fan-out'
    );
  }
  if (MAX_HEAVY_TYPECHECK_CONCURRENCY !== 1) {
    errors.push(
      `MAX_HEAVY_TYPECHECK_CONCURRENCY must stay 1 for ${PREFLIGHT_TYPECHECK_BUDGET_SCHEMA}`
    );
  }

  if (errors.length) {
    console.error(
      `${PREFLIGHT_TYPECHECK_INVARIANT} failed:\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  console.log(
    `${PREFLIGHT_TYPECHECK_INVARIANT} ok (${PREFLIGHT_TYPECHECK_BUDGET_SCHEMA})`
  );
}

main();
