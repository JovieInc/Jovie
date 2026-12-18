import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';

describe('Audience People admin contacts visual routing', () => {
  it('captures Audience People display-name fixes through the admin contacts story', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/admin/contacts-table/AdminContactsTable.stories.tsx',
      'apps/web/components/features/admin/contacts-table/AdminContactsTable.tsx',
      'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.stories.tsx',
      'apps/web/components/features/admin/contacts/AdminContactStageMark.stories.tsx',
      'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.tsx',
      'apps/web/lib/admin/canonical-contact-source-rows.ts',
      'apps/web/lib/admin/contacts.ts',
      'apps/web/lib/contacts/person-display-name.ts',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/iframe.html?id=admin-tables-contacts--default&viewMode=story',
    ]);
  });
});
