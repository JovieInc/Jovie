#!/usr/bin/env node
/**
 * JOV-16988 structural gate: CI web typecheck telemetry + hard ratchets (JOV-17155).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CI_TYPECHECK_CI_TELEMETRY_INVARIANT = 'JOV-INV-048';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function main() {
  const ciYml = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const ciFast = readFileSync(
    resolve(ROOT, 'scripts/ci-fast-lanes.mjs'),
    'utf8'
  );
  const errors = [];

  if (!ciYml.includes('ci-typecheck-ci-telemetry.mjs')) {
    errors.push(
      'ci.yml must invoke scripts/ci-typecheck-ci-telemetry.mjs on ci-fast-typecheck'
    );
  }
  if (!ciYml.includes('ci-typecheck-telemetry')) {
    errors.push('ci.yml must upload ci-typecheck-telemetry artifacts');
  }
  if (!ciYml.includes('ci-runner-kill-guard.mjs')) {
    errors.push('ci.yml must invoke ci-runner-kill-guard on PR Ready jobs');
  }
  if (!ciFast.includes('typecheckTelemetryForLane')) {
    errors.push('ci-fast-lanes must capture web-tests extended diagnostics');
  }
  if (!ciFast.includes("failureKind: 'runner-kill'")) {
    errors.push('ci-fast-lanes must classify runner-kill lane failures');
  }
  try {
    readFileSync(
      resolve(ROOT, '.github/ci-harness/ci-typecheck-ci-ratchet.json'),
      'utf8'
    );
  } catch {
    errors.push('missing .github/ci-harness/ci-typecheck-ci-ratchet.json');
  }

  if (errors.length) {
    console.error(
      `${CI_TYPECHECK_CI_TELEMETRY_INVARIANT} failed:\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  console.log(
    `${CI_TYPECHECK_CI_TELEMETRY_INVARIANT} ok (ci-typecheck-ci-telemetry)`
  );
}

main();
