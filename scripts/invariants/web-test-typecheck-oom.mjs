#!/usr/bin/env node
/**
 * JOV-16988 / JOV-16698: web tests typecheck heap exhaustion must surface as
 * infrastructure (exit 75 + WEB_TEST_TYPECHECK_OOM) so ci-fast does not fail PRs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isJavaScriptHeapExhaustion } from '../typecheck-scripts.mjs';

export const WEB_TEST_TYPECHECK_OOM_INVARIANT = 'JOV-INV-042';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function main() {
  const errors = [];
  const tool = readFileSync(
    resolve(ROOT, 'scripts/typecheck-web-tests.mjs'),
    'utf8'
  );
  if (!tool.includes('isJavaScriptHeapExhaustion')) {
    errors.push(
      'typecheck-web-tests.mjs must classify heap exhaustion via isJavaScriptHeapExhaustion'
    );
  }
  if (!tool.includes('process.exit(75)')) {
    errors.push('typecheck-web-tests.mjs must exit 75 on heap exhaustion');
  }
  if (
    !isJavaScriptHeapExhaustion(
      'FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory'
    )
  ) {
    errors.push('isJavaScriptHeapExhaustion must match mark-compacts OOM text');
  }
  if (errors.length) {
    console.error(
      `${WEB_TEST_TYPECHECK_OOM_INVARIANT} failed:\n- ${errors.join('\n- ')}`
    );
    process.exit(1);
  }
  console.log(`${WEB_TEST_TYPECHECK_OOM_INVARIANT} ok`);
}

main();
