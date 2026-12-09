import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(
  process.cwd(),
  'components/molecules/filters/FilterSearchInput.tsx'
);

describe('FilterSearchInput composite focus contract', () => {
  it('uses CompositeField + HostDrawnInput without stacked border and ring utilities', () => {
    const source = readFileSync(SOURCE, 'utf8');
    expect(source).toContain('<CompositeField');
    expect(source).toContain('<HostDrawnInput');
    expect(source).not.toMatch(/<input\b/);
    expect(source).not.toMatch(/focus-visible:ring-/);
    expect(source).not.toMatch(/focus-visible:border-\(/);
  });
});
