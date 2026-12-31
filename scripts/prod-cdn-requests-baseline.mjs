#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/lib/prod-cdn-requests-baseline.json","semantic":"combine-safe","reason":"Reference-only daily CDN ceiling; counts tighten manually after measured savings land."}
/**
 * Reference reader for the production CDN request ceiling (JOV-17080).
 * Spend reporting and Linear comments cite this file; it does not gate merges yet.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BASELINE_PATH = 'scripts/lib/prod-cdn-requests-baseline.json';

export function readProdCdnRequestsBaseline(root = process.cwd()) {
  const path = `${root}/${BASELINE_PATH}`;
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  if (parsed?.schema !== 'jovie.prod-cdn-requests-baseline/v1') {
    throw new Error(`Unexpected schema in ${BASELINE_PATH}`);
  }
  return parsed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(readProdCdnRequestsBaseline(), null, 2));
}
