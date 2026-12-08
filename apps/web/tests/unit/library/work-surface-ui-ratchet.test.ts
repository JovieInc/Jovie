import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { USER_ACCOUNT_MENU_FOOTER_PLACEMENT } from '@/components/organisms/user-button/UserButton';

/**
 * Work surface UI ratchets (Tim 2026-12-07). DSC-22 owns broader shell
 * invariants docs — these Vitest source contracts lock the fixes here.
 */

const appRoot = resolve(__dirname, '../../..');

function readSource(relativePath: string): string {
  return readFileSync(resolve(appRoot, relativePath), 'utf8');
}

describe('Work list dense row alignment', () => {
  const librarySurface = readSource(
    'app/app/(shell)/library/LibrarySurface.tsx'
  );
  const catalogColumns = readSource(
    'components/features/library/library-catalog-columns.tsx'
  );

  it('keeps list-view artwork within the 32px dense row', () => {
    expect(librarySurface).toContain('h-8 w-8 shrink-0');
    expect(librarySurface).not.toMatch(
      /system-b-library-artwork-shell group\/artwork h-10 w-10/
    );
  });

  it('centers the status glyph on the same row height as other cells', () => {
    expect(catalogColumns).toContain('flex h-8 items-center justify-center');
    expect(catalogColumns).not.toContain('flex h-6 items-center');
  });
});

describe('Work footer status copy', () => {
  const statusBar = readSource(
    'app/app/(shell)/library/library-status-bar.tsx'
  );

  it('formats counts through the shared pluralized helper', () => {
    expect(statusBar).toContain(
      'formatLibraryStatusLabel(visibleCount, totalCount)'
    );
    expect(statusBar).not.toMatch(
      /\{visibleCount\} of \{pluralize\(totalCount, 'Item'\)\}/
    );
  });

  it('reserves footer row height so the label does not clip', () => {
    expect(statusBar).toContain('min-h-(--app-shell-footer-row-height)');
    expect(statusBar).toContain('leading-4');
  });
});

describe('Account menu footer placement contract', () => {
  const userButton = readSource(
    'components/organisms/user-button/UserButton.tsx'
  );

  it('exports a footer placement preset consumed by the component', () => {
    expect(USER_ACCOUNT_MENU_FOOTER_PLACEMENT).toMatchObject({
      side: 'top',
      align: 'start',
      sideOffset: 8,
    });
  });

  it('opens the footer account menu upward with the wide content shell', () => {
    expect(userButton).toContain(
      'const isFooterAccount = Boolean(footerStatus)'
    );
    expect(userButton).toMatch(
      /isFooterAccount\s*\?\s*USER_MENU_CONTENT_CLASS/s
    );
    expect(userButton).toMatch(
      /isFooterAccount\s*\?\s*USER_ACCOUNT_MENU_FOOTER_SIDE_OFFSET/s
    );
    expect(userButton).toMatch(
      /side=\{isFooterAccount \|\| isSidebarIdentityRow \? 'top' : 'bottom'\}/
    );
  });
});

describe('Work stage tabs toolbar spacing', () => {
  const librarySurface = readSource(
    'app/app/(shell)/library/LibrarySurface.tsx'
  );

  it('keeps stage pills from crushing against the toolbar edge', () => {
    expect(librarySurface).toContain("className='gap-0.5'");
    expect(librarySurface).toMatch(
      /data-testid='library-stage-tabs'[\s\S]*shrink-0 py-0\.5/
    );
    expect(librarySurface).toContain(
      'triggerClassName={LIBRARY_DESKTOP_CONTROL_DENSITY_CLASS}'
    );
  });
});
