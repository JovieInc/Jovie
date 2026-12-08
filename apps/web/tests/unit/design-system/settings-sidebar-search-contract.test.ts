import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(
  process.cwd(),
  'components/organisms/SettingsSidebarNav.tsx'
);

describe('Settings sidebar search composite contract', () => {
  it('uses AppSearchField with sidebar label inset (not standalone Input)', () => {
    const source = readFileSync(SOURCE, 'utf8');
    expect(source).toContain('<CompositeField');
    expect(source).toContain('<HostDrawnInput');
    expect(source).toContain('SIDEBAR_ENTRY_LABEL_INSET_CLASS');
    expect(source).not.toMatch(/<Input\b/);
    expect(source).not.toMatch(/from '@jovie\/ui'.*\bInput\b/);
  });
});
