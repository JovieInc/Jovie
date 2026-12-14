import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(process.cwd(), 'components/molecules/AppSearchField.tsx');

/**
 * Toolbar and shell inline search must compose CompositeField + HostDrawnInput
 * (same contract as HeaderSearchSurface, PillSearch, CmdKSearchField). Nesting
 * the DS Input inside CompositeField stacks a second border/ring on focus.
 */
describe('AppSearchField composite focus contract', () => {
  it('uses HostDrawnInput inside CompositeField and never the standalone Input', () => {
    const source = readFileSync(SOURCE, 'utf8');
    expect(source).toContain('<CompositeField');
    expect(source).toContain('<HostDrawnInput');
    expect(source).not.toMatch(/<Input\b/);
    expect(source).not.toMatch(/from '@jovie\/ui'.*\bInput\b/);
    expect(source).toMatch(/min-w-0 flex-1/);
  });
});
