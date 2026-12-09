#!/usr/bin/env node
/**
 * jovie-accordion-minimum: marketing accordion primitives must not render
 * bounded disclosure for fewer than two real items (JOV-17013).
 *
 *   node scripts/lint-accordion-minimum.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');

/** @type {{ path: string, patterns: RegExp[] }[]} */
export const ACCORDION_MINIMUM_CONTRACTS = [
  {
    path: 'components/marketing/FeatureAccordion.tsx',
    patterns: [/items\.length\s*<\s*2/],
  },
  {
    path: 'components/marketing/NumberedSection.tsx',
    patterns: [/subItems\?\.length\s*===\s*1/, /subItems\.length\s*>=\s*2/],
  },
  {
    path: 'components/marketing/ClientFaqAccordion.tsx',
    patterns: [/items\.length\s*===\s*0/, /items\.length\s*===\s*1/],
  },
];

/**
 * @param {string} relativePath
 * @param {string} source
 * @param {RegExp[]} patterns
 * @returns {string[]}
 */
export function verifyAccordionMinimumContract(relativePath, source, patterns) {
  const missing = patterns.filter(pattern => !pattern.test(source));
  return missing.map(
    () =>
      `${relativePath}: missing accordion minimum-item guard (expected ${patterns.map(p => p.source).join(', ')})`
  );
}

/**
 * @returns {string[]}
 */
export function lintAccordionMinimum() {
  const errors = [];
  for (const { path: relativePath, patterns } of ACCORDION_MINIMUM_CONTRACTS) {
    const absolute = join(webRoot, relativePath);
    const source = readFileSync(absolute, 'utf8');
    errors.push(
      ...verifyAccordionMinimumContract(relativePath, source, patterns)
    );
  }
  return errors;
}

function main() {
  const errors = lintAccordionMinimum();
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log('lint-accordion-minimum: ok');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
