import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(import.meta.dirname, '..', '..', '..');

describe('count and filter chip authority policy', () => {
  it('keeps library toolbar counts tied to the same asset selectors as the grid', () => {
    const surface = readFileSync(
      join(WEB_ROOT, 'app/app/(shell)/library/LibrarySurface.tsx'),
      'utf8'
    );
    const statusBar = readFileSync(
      join(WEB_ROOT, 'app/app/(shell)/library/library-status-bar.tsx'),
      'utf8'
    );

    expect(surface).toContain('visibleCount={visibleAssets.length}');
    expect(surface).toContain('totalCount={effectiveAssets.length}');
    expect(surface).toContain('<PageToolbarFilterChips');
    expect(surface).toContain('computeLibraryStatusHiddenNote');
    expect(statusBar).toContain("data-testid='library-status-hidden-note'");
  });

  it('keeps contacts toolbar counts tied to the rendered table rows', () => {
    const contacts = readFileSync(
      join(
        WEB_ROOT,
        'components/features/dashboard/organisms/contacts-table/ContactsTable.tsx'
      ),
      'utf8'
    );

    expect(contacts).toContain('data={contacts}');
    expect(contacts).toMatch(/contacts\.length/);
    expect(contacts).toContain("data-testid='contacts-toolbar-count'");
  });

  it('keeps release filter badges stable against the unfiltered catalog', () => {
    const subheader = readFileSync(
      join(
        WEB_ROOT,
        'components/features/dashboard/organisms/release-provider-matrix/ReleaseTableSubheader.tsx'
      ),
      'utf8'
    );

    expect(subheader).toMatch(
      /Compute filter counts from all \(unfiltered\) releases/
    );
    expect(subheader).toContain('allReleases');
  });
});
