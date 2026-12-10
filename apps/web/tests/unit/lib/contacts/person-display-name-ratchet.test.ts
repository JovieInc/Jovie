import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(process.cwd());

const PERSON_CELL_CALL_SITES = [
  'components/features/admin/contacts-table/AdminContactsTable.tsx',
  'components/features/dashboard/organisms/contacts-table/columns.tsx',
  'components/features/dashboard/organisms/EarningsTab.tsx',
  'components/features/admin/waitlist-table/utils/column-renderers.tsx',
  'components/features/admin/leads/LeadTable.tsx',
  'components/features/admin/hud/FounderFunnelDrilldown.tsx',
  'components/features/admin/admin-users-table/utils/column-renderers.tsx',
];

const FORBIDDEN_NAME_FALLBACK = /name=\{[^}]*\?\?\s*[''']—[''']/;

describe('personDisplayName ratchet', () => {
  it.each(PERSON_CELL_CALL_SITES)(
    'forbids em-dash PersonCell name fallbacks in %s',
    relativePath => {
      const source = readFileSync(join(WEB_ROOT, relativePath), 'utf8');
      expect(
        FORBIDDEN_NAME_FALLBACK.test(source),
        'Use personDisplayName() instead of ?? "—" for PersonCell names.'
      ).toBe(false);
    }
  );

  it('AdminContactsTable uses personDisplayName for the name column', () => {
    const source = readFileSync(
      join(WEB_ROOT, PERSON_CELL_CALL_SITES[0]),
      'utf8'
    );
    expect(source).toContain('personDisplayName(');
    expect(source).not.toMatch(
      /displayName \?\? row\.original\.email \?\? '—'/
    );
  });
});
