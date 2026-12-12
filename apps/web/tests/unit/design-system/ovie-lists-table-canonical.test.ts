import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(import.meta.dirname, '../../..');

const CANONICAL_LIST_SOURCES = [
  'components/features/admin/lists/OvieListWorkspace.tsx',
  'components/features/admin/lists/OvieSmartViewWorkspace.tsx',
];

describe('Ovie lists table canonical guard (JOV-17009)', () => {
  it('routes list workspaces through AdminDataTable, not hand-rolled member ul rows', () => {
    for (const file of CANONICAL_LIST_SOURCES) {
      const source = readFileSync(join(WEB_ROOT, file), 'utf8');
      expect(source).toContain('OvieListMembersTable');
      expect(source).not.toMatch(
        /<ul[^>]*aria-label=\{`\$\{detail\.list\.name\} creators`\}/
      );
      expect(source).not.toMatch(/<CreatorSourcingRow/);
    }
  });

  it('keeps triage on TriageDeck without forking the list grid', () => {
    const workspace = readFileSync(
      join(WEB_ROOT, 'components/features/admin/lists/OvieListWorkspace.tsx'),
      'utf8'
    );
    expect(workspace).toContain('TriageDeck');
    expect(workspace).toContain('OvieListMembersTable');
  });
});
