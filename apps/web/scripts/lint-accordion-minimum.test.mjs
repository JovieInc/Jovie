import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCORDION_MINIMUM_CONTRACTS,
  lintAccordionMinimum,
  verifyAccordionMinimumContract,
} from './lint-accordion-minimum.mjs';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('lint-accordion-minimum', () => {
  it('passes on the canonical marketing accordion sources', () => {
    expect(lintAccordionMinimum()).toEqual([]);
  });

  it('reports missing guards', () => {
    const errors = verifyAccordionMinimumContract(
      'components/marketing/FeatureAccordion.tsx',
      'export function FeatureAccordion() { return null; }',
      ACCORDION_MINIMUM_CONTRACTS[0].patterns
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  it('covers every contracted file on disk', () => {
    for (const { path: relativePath } of ACCORDION_MINIMUM_CONTRACTS) {
      expect(() =>
        readFileSync(join(webRoot, relativePath), 'utf8')
      ).not.toThrow();
    }
  });
});
