#!/usr/bin/env node
/**
 *   node scripts/sources-of-truth.mjs [--write]
 * Validates canon/sources-of-truth.json (every owner and derived path exists,
 * one owner per domain) and checks that canon/SOURCES_OF_TRUTH.md is the
 * rendered map. --write regenerates the markdown.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readSourcesOfTruth,
  renderSourcesOfTruth,
  SOT_DOC_PATH,
  validateSourcesOfTruth,
} from './lib/sources-of-truth.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const map = readSourcesOfTruth(root);
const problems = validateSourcesOfTruth(map, root);
// These documents defer offer priority and terms to the audited record.
const offerLink =
  '[JOV-9709 offer record](https://linear.app/jovie/issue/JOV-9709/single-source-offer-record-pricing-and-plan-display-as-audited-data)';
const offerDocs = [
  'canon/PRODUCT.md',
  'canon/POSITIONING.md',
  'docs/PRODUCT_CAPABILITIES.md',
];
const independentPriority =
  /(?:#\s*1|number[- ]one|top|primary|current (?:product|offer))\s+priority\b/i;

for (const path of offerDocs) {
  const source = readFileSync(resolve(root, path), 'utf8');
  const priorityHeading = '## Current product priority';
  const prioritySection = source
    .split(priorityHeading + '\n')[1]
    ?.split(/\n#{1,2} /)[0]
    .trim();
  const content = source.replace(priorityHeading + '\n', '');
  if (
    !content.includes(offerLink) ||
    (path === 'canon/PRODUCT.md' &&
      prioritySection !== 'See the ' + offerLink + '.') ||
    (path !== 'canon/PRODUCT.md' && prioritySection !== undefined) ||
    independentPriority.test(content) ||
    content.includes('youtube-artist-closed-loop-mvp-v1')
  ) {
    problems.push(
      path +
        ' must defer the current product priority to the JOV-9709 offer record.'
    );
  }
}

const rendered = renderSourcesOfTruth(map);
const docPath = resolve(root, SOT_DOC_PATH);
if (process.argv.includes('--write')) writeFileSync(docPath, rendered);
else {
  let current = '';
  try {
    current = readFileSync(docPath, 'utf8');
  } catch {}
  if (current !== rendered)
    problems.push(
      `${SOT_DOC_PATH} is stale; run node scripts/sources-of-truth.mjs --write`
    );
}
if (problems.length) {
  for (const p of problems) console.error(`sources-of-truth: ${p}`);
  process.exit(1);
}
console.log(
  `sources-of-truth: ${map.domains.length} domains, each with one owner.`
);
